// ============================================================================
// Ticket AI — versión ONLINE (Supabase) con espacios múltiples, multi-foto,
// re-petición de fotos si no cuadra, y prompt de texto + voz (Groq Whisper).
//
// Dependencias (instálalas con: npx expo install <cada una>):
//   @supabase/supabase-js  react-native-url-polyfill
//   @react-native-async-storage/async-storage
//   expo-image-picker  expo-audio  expo-linking  react-native-svg
//
// Las credenciales de Supabase van en .env.local (ver .env.example).
// La clave de Groq se guarda como secreto en Supabase, nunca en la app.
// En app.json añade:  "scheme": "ticketai"   (para los enlaces de invitación)
// ============================================================================

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Image, Modal,
  ActivityIndicator, Alert, Platform, StatusBar, Share, FlatList, KeyboardAvoidingView,
  Animated, Easing, Dimensions, StyleSheet,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import { useAudioRecorder, AudioModule, RecordingPresets } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import * as Notifications from "expo-notifications";

// Cómo se muestran las notificaciones cuando la app está abierta
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: true }),
});

// Registra el dispositivo para notificaciones y guarda el token en el perfil.
// El icono y el color de la notificación se configuran en app.json (usan tu logo).
async function registerPush(userId) {
  try {
    const settings = await Notifications.getPermissionsAsync();
    let status = settings.status;
    if (status !== "granted") { const req = await Notifications.requestPermissionsAsync(); status = req.status; }
    if (status !== "granted") return;
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "Slicify", importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: "#16C793",
      });
    }
    const tok = await Notifications.getExpoPushTokenAsync();
    if (tok && tok.data && userId) {
      await supabase.from("profiles").update({ push_token: tok.data }).eq("id", userId);
    }
  } catch (e) { /* silencioso: si falla, la app sigue funcionando */ }
}
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Circle, Rect, Polygon, Path, Line, G, Defs, LinearGradient, RadialGradient, Stop } from "react-native-svg";
import { supabase, SUPABASE_URL } from "./supabase";

// La clave de Groq YA NO vive aquí: está en la Edge Function 'ai-proxy' de Supabase.
const AI_PROXY = SUPABASE_URL + "/functions/v1/ai-proxy";
const OCR_MODEL = "qwen/qwen3.6-27b";
const STT_MODEL = "whisper-large-v3-turbo";

// Error especial cuando el usuario agota su cuota gratis del mes.
class LimitError extends Error { constructor(info) { super("limit_reached"); this.info = info; } }

// Llama a la Edge Function con el token del usuario. kind: 'scan' | 'voice' | 'budget'.
async function callAI(kind, payload) {
  const { data: sess } = await supabase.auth.getSession();
  const token = sess && sess.session ? sess.session.access_token : "";
  if (!token) throw new Error("Inicia sesión para usar la IA.");
  const res = await fetch(AI_PROXY, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ kind, ...payload }),
  });
  if (res.status === 429) { const info = await res.json(); throw new LimitError(info); }
  if (!res.ok) { const tx = await res.text(); throw new Error("IA " + res.status + ": " + tx.slice(0, 120)); }
  return res.json();
}

/* ---------------- i18n (ES/EN; otros idiomas caen a EN) ---------------- */
const LANGS = [{ code: "en", name: "English", flag: "🇬🇧" }, { code: "es", name: "Español", flag: "🇪🇸" }, { code: "fr", name: "Français", flag: "🇫🇷" }, { code: "it", name: "Italiano", flag: "🇮🇹" }, { code: "de", name: "Deutsch", flag: "🇩🇪" }];
const T = {
  en: {
    welcome: "Welcome to Slicify", skip: "Skip", next: "Next", start: "Get started", authSub: "Track spending and split bills from one receipt.", signIn: "Sign in", signUp: "Sign up", yourName: "Your name", namePh: "e.g. Alex", email: "Email", emailPh: "you@email.com", password: "Password", passPh: "At least 6 characters", createAccount: "Create account", haveAccount: "Already have an account?", noAccount: "New here?", checkEmail: "Check your email to confirm your account, then sign in.", forgotLink: "Forgot password?", mustAccept: "You must accept the Service Agreement to continue.", agreePre: "I have read and accept the", agreeTerms: "Service Agreement", agreeMarketing: "Send me app news, improvements and plans by email (max once a month). Optional.", verifyTitle: "Check your email", verifyBody: "We sent a verification link to {email}. Tap it to activate your account.", verifyHint: "Once verified, come back and sign in. Check your spam folder if you don't see it.", verifyResend: "Resend email", verifyResent: "If the account needs it, we've sent the email again.", forgotTitle: "Reset your password", forgotSub: "Enter your email and we'll send you a link to set a new password.", sendReset: "Send link", resetSent: "If an account exists with that email, we've sent a link to reset your password. Check your inbox (and spam).", backToSignIn: "Back to sign in", newPassTitle: "New password", newPassSub: "Choose a new password for your account.", newPass: "New password", repeatPass: "Repeat password", savePass: "Save password", passChanged: "Password updated. You can sign in now.", passMismatch: "Passwords don't match.", linkExpiredTitle: "Link expired", linkExpired: "This reset link has expired or is no longer valid. Request a new one.", requestNew: "Request a new link", enterWithout: "Enter without changing it",
    spaces: "Spaces", noSpaces: "You have no spaces yet. Create one or join with a code.", createSpace: "Create space", joinSpace: "Join with code", spaceNamePh: "Space name (e.g. Flat, Lisbon trip)", codePh: "Code (e.g. AB12CD)", membersN: "{n} members", create: "Create", join: "Join", invite: "Invite", switchSpace: "Spaces", signOut: "Sign out", joinToast: "Join space {code}?", privacyPolicy: "Privacy Policy", deleteAccount: "Delete account", deleteAccountQ: "This permanently deletes your account and personal data. This cannot be undone.", deleteAccountSure: "Are you absolutely sure?", deleteAccountSure2: "Your account, receipts and balances will be erased for good.", deleteConfirm: "Delete forever", cancel: "Cancel",
    hello: "Hi, {name}", spentMonth: "SPENT THIS MONTH", ofBudget: "of {x}", noBudget: "no budget", tickets: "Receipts", theyOweMe: "They owe me", iOwe: "I owe", newPayment: "New payment", payment: "Payment", paySub: "Log a payment without a receipt. E.g. someone covered your part in cash.", payAmount: "Amount", payWhoPaid: "Who paid?", payForWho: "Paid for whom?", payForHint: "Pick one or several — the amount is split equally among them.", payNote: "Note", payNotePh: "e.g. cinema ticket, cash loan…", payAmountErr: "Enter a valid amount.", payForErr: "Pick at least one person.", payPreview: "{payer} paid {amount} for {n}. Each owes {each}.", byCategory: "By category", emptyMonth: "No expenses this month. Tap the camera.",
    newTicket: "New receipt", takePhoto: "Take photo", pickGallery: "Gallery", addPhoto: "Add photo", photosN: "{n} photo(s)", analyze: "Analyze with AI", aiReading: "Reading…", manual: "or manual entry", mismatch: "Lines don't add up ({sum} vs {total}). Add another clearer photo.", reanalyze: "Re-analyze", products: "Products", addItem: "Add", noItems: "No items detected. Add them or edit the total.", itemName: "Product name", useItemsSum: "Use sum of items: {sum}",
    splitPromptPh: "How to split? e.g. evenly, between Ana and me…", recording: "Recording… tap to stop", transcribing: "Transcribing…", micHint: "Type or record how it's split",
    reviewData: "Check the details", merchant: "Merchant", merchantPh: "Store name", date: "Date", today: "Today", category: "Category", lines: "Lines", add: "Add", product: "Item", tax: "Tax", currency: "Currency", total: "Total", note: "Note", notePh: "e.g. Ana's dinner", cont: "Continue",
    howSplit: "How is it split?", onlyMe: "Only me", shared: "Shared", whoPart: "WHO?", addName: "Add name", method: "SPLIT", equal: "Equal", perItem: "Per item", manualM: "Manual", whoPaid: "WHO PAID?", summary: "SUMMARY", paid: "(paid)", save: "Save", me: "Me", you: "you", noLines: "No lines. Use equal or manual.", restTo: "THE REST IS PAID BY", aiEqual: "AI: split equally", aiItems: "AI: split per item",
    friends: "Friends", owesYou: "owes you", youOwe: "you owe", even: "Settled", settle: "Settle {x}", noFriends: "No shared expenses yet.", noMovements: "No movements.", settled: "Settled",
    history: "History", searchPh: "Search…", results: "RESULTS", monthTickets: "THIS MONTH", allTickets: "ALL RECEIPTS", nothing: "Nothing found.", noTickets: "No receipts this month.", receipt: "Receipt", splitBy: "SPLIT · paid by {name}", deleteTicket: "Delete receipt", deleteQ: "Delete this receipt?", edit: "Edit",
    settings: "Settings", budgets: "Monthly budgets", budgetAiTitle: "AI budget assistant", budgetAiSub: "Tell it your monthly amount, your habits and how much you want to save. It fills in a suggested budget you can edit.", budgetAiPh: "e.g. I have 900/month, I rarely use transport, I eat out twice a week, I go out with friends and I want to save 100…", budgetAiBtn: "Suggest budget", budgetDone: "Done — review the amounts and tap Save.", budgetTips: "HOW TO SPEND WITH YOUR HEAD", spentOf: "{spent} of {bud}", left: "left", spentVsBudget: "spent / budgeted", catTotal: "{n} receipts · {total} total", budgetFail: "Couldn't generate a budget. Try adding more detail.", limitTitle: "Monthly AI limit reached", limitScan: "You've used your {n} free AI scans this month. You can keep adding receipts manually, or go Premium for unlimited AI.", limitBudget: "You've used your {n} free AI budget suggestions this month. Go Premium for unlimited.", manualEntry: "Manual entry", totalBudget: "Total budget", savingsTitle: "Monthly savings", savingsSub: "Set aside a fixed amount each month. It's a goal, not a category — it doesn't count as spending.", savingsGoal: "Savings goal", savingsHint: "Saving {amount} a month adds up to {year} in a year.", prefs: "Preferences", baseCur: "Base currency", darkMode: "Dark mode", language: "Language", exportCSV: "Export (CSV)", shareBtn: "Share",
    weekdays: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"], cats: { FOOD: "Food", TRANSPORT: "Transport", LEISURE: "Leisure", HEALTH: "Health", SUBS: "Subs", HOME: "Home", SHOPPING: "Shopping", OTHER: "Other" },
  },
  es: {
    welcome: "Bienvenido a Slicify", skip: "Saltar", next: "Siguiente", start: "Empezar", authSub: "Controla gastos y divide cuentas desde un ticket.", signIn: "Iniciar sesión", signUp: "Registrarse", yourName: "Tu nombre", namePh: "Ej. Marta", email: "Correo", emailPh: "tu@correo.com", password: "Contraseña", passPh: "Mínimo 6 caracteres", createAccount: "Crear cuenta", haveAccount: "¿Ya tienes cuenta?", noAccount: "¿Nuevo por aquí?", checkEmail: "Revisa tu correo para confirmar la cuenta y luego inicia sesión.", forgotLink: "¿Has olvidado la contraseña?", mustAccept: "Debes aceptar el Acuerdo de servicio para continuar.", agreePre: "He leído y acepto el", agreeTerms: "Acuerdo de servicio", agreeMarketing: "Quiero recibir por correo novedades, mejoras y planes de la app (máximo una vez al mes). Opcional.", verifyTitle: "Revisa tu correo", verifyBody: "Hemos enviado un enlace de verificación a {email}. Púlsalo para activar tu cuenta.", verifyHint: "Cuando lo verifiques, vuelve e inicia sesión. Mira la carpeta de spam si no lo ves.", verifyResend: "Reenviar correo", verifyResent: "Si la cuenta lo necesita, hemos vuelto a enviar el correo.", forgotTitle: "Recuperar contraseña", forgotSub: "Escribe tu correo y te enviaremos un enlace para poner una contraseña nueva.", sendReset: "Enviar enlace", resetSent: "Si existe una cuenta con ese correo, te hemos enviado un enlace para cambiar la contraseña. Revisa tu bandeja (y el spam).", backToSignIn: "Volver a iniciar sesión", newPassTitle: "Nueva contraseña", newPassSub: "Elige una contraseña nueva para tu cuenta.", newPass: "Nueva contraseña", repeatPass: "Repite la contraseña", savePass: "Guardar contraseña", passChanged: "Contraseña actualizada. Ya puedes iniciar sesión.", passMismatch: "Las contraseñas no coinciden.", linkExpiredTitle: "Enlace caducado", linkExpired: "Este enlace de recuperación ha caducado o ya no es válido. Solicita uno nuevo.", requestNew: "Solicitar un enlace nuevo", enterWithout: "Entrar sin cambiarla",
    spaces: "Espacios", noSpaces: "Aún no tienes espacios. Crea uno o únete con un código.", createSpace: "Crear espacio", joinSpace: "Unirme con código", spaceNamePh: "Nombre (ej. Piso, Viaje a Lisboa)", codePh: "Código (ej. AB12CD)", membersN: "{n} miembros", create: "Crear", join: "Unirme", invite: "Invitar", switchSpace: "Espacios", signOut: "Cerrar sesión", joinToast: "¿Unirte al espacio {code}?", privacyPolicy: "Política de privacidad", deleteAccount: "Eliminar cuenta", deleteAccountQ: "Esto elimina permanentemente tu cuenta y tus datos personales. No se puede deshacer.", deleteAccountSure: "¿Estás totalmente seguro?", deleteAccountSure2: "Tu cuenta, tickets y saldos se borrarán para siempre.", deleteConfirm: "Borrar para siempre", cancel: "Cancelar",
    hello: "Hola, {name}", spentMonth: "GASTADO ESTE MES", ofBudget: "de {x}", noBudget: "sin presupuesto", tickets: "Tickets", theyOweMe: "Me deben", iOwe: "Debo", newPayment: "Nuevo pago", payment: "Pago", paySub: "Registra un pago sin ticket. Ej. alguien pagó tu parte en efectivo.", payAmount: "Importe", payWhoPaid: "¿Quién pagó?", payForWho: "¿Por quién se pagó?", payForHint: "Elige una o varias personas — el importe se reparte a partes iguales entre ellas.", payNote: "Nota", payNotePh: "ej. entrada del cine, préstamo…", payAmountErr: "Escribe un importe válido.", payForErr: "Elige al menos una persona.", payPreview: "{payer} pagó {amount} por {n}. Cada uno debe {each}.", byCategory: "Por categoría", emptyMonth: "Sin gastos este mes. Toca la cámara.",
    newTicket: "Nuevo ticket", takePhoto: "Hacer foto", pickGallery: "Galería", addPhoto: "Añadir foto", photosN: "{n} foto(s)", analyze: "Analizar con IA", aiReading: "Leyendo…", manual: "o entrada manual", mismatch: "Las líneas no cuadran ({sum} vs {total}). Añade otra foto más clara.", reanalyze: "Reanalizar", products: "Productos", addItem: "Añadir", noItems: "No se detectaron productos. Añádelos o edita el total.", itemName: "Nombre del producto", useItemsSum: "Usar suma de productos: {sum}",
    splitPromptPh: "¿Cómo se reparte? Ej: a medias, entre Ana y yo…", recording: "Grabando… toca para parar", transcribing: "Transcribiendo…", micHint: "Escribe o graba cómo se reparte",
    reviewData: "Revisa los datos", merchant: "Comercio", merchantPh: "Nombre del comercio", date: "Fecha", today: "Hoy", category: "Categoría", lines: "Líneas", add: "Añadir", product: "Producto", tax: "IVA", currency: "Moneda", total: "Total", note: "Nota", notePh: "Ej. cena de Ana", cont: "Continuar",
    howSplit: "¿Cómo se reparte?", onlyMe: "Solo yo", shared: "Compartido", whoPart: "¿QUIÉN?", addName: "Añadir nombre", method: "DIVISIÓN", equal: "Iguales", perItem: "Por producto", manualM: "Manual", whoPaid: "¿QUIÉN PAGÓ?", summary: "RESUMEN", paid: "(pagó)", save: "Guardar", me: "Yo", you: "yo", noLines: "Sin líneas. Usa iguales o manual.", restTo: "EL RESTO LO PAGA", aiEqual: "IA: repartir a partes iguales", aiItems: "IA: repartir por productos",
    friends: "Amigos", owesYou: "te debe", youOwe: "le debes", even: "En paz", settle: "Saldar {x}", noFriends: "Aún no hay gastos compartidos.", noMovements: "Sin movimientos.", settled: "Saldado",
    history: "Historial", searchPh: "Buscar…", results: "RESULTADOS", monthTickets: "ESTE MES", allTickets: "TODOS LOS TICKETS", nothing: "Nada encontrado.", noTickets: "Sin tickets este mes.", receipt: "Ticket", splitBy: "REPARTO · pagó {name}", deleteTicket: "Eliminar ticket", deleteQ: "¿Eliminar este ticket?", edit: "Editar",
    settings: "Ajustes", budgets: "Presupuestos mensuales", budgetAiTitle: "Asistente de presupuesto IA", budgetAiSub: "Cuéntale cuánto tienes al mes, tus hábitos y cuánto quieres ahorrar. Te rellena un presupuesto sugerido que puedes editar.", budgetAiPh: "Ej. tengo 600€/mes, viajo poco en transporte público, como dos veces fuera, salgo a beber con amigos y quiero ahorrar 100€…", budgetAiBtn: "Sugerir presupuesto", budgetDone: "Listo: revisa las cantidades y pulsa Guardar.", budgetTips: "CÓMO GASTAR CON CABEZA", spentOf: "{spent} de {bud}", left: "libre", spentVsBudget: "gastado / presupuestado", catTotal: "{n} tickets · {total} en total", budgetFail: "No se pudo generar. Prueba a dar más detalle.", limitTitle: "Límite de IA del mes", limitScan: "Has usado tus {n} escaneos con IA gratis del mes. Puedes seguir añadiendo tickets a mano, o pasar a Premium para IA ilimitada.", limitBudget: "Has usado tus {n} sugerencias de presupuesto con IA del mes. Pasa a Premium para ilimitado.", manualEntry: "Entrada manual", totalBudget: "Total presupuesto", savingsTitle: "Ahorro mensual", savingsSub: "Aparta una cantidad fija cada mes. Es una meta, no una categoría — no cuenta como gasto.", savingsGoal: "Meta de ahorro", savingsHint: "Ahorrar {amount} al mes suman {year} en un año.", prefs: "Preferencias", baseCur: "Moneda base", darkMode: "Modo oscuro", language: "Idioma", exportCSV: "Exportar (CSV)", shareBtn: "Compartir",
    weekdays: ["L", "M", "X", "J", "V", "S", "D"], cats: { FOOD: "Comida", TRANSPORT: "Transporte", LEISURE: "Ocio", HEALTH: "Salud", SUBS: "Suscrip.", HOME: "Hogar", SHOPPING: "Compras", OTHER: "Otros" },
  },
};
const tr = (lang, k, v) => { let s = (T[lang] && T[lang][k]) != null ? T[lang][k] : T.en[k] != null ? T.en[k] : k; if (v) Object.keys(v).forEach((x) => (s = String(s).replace("{" + x + "}", v[x]))); return s; };
const catLabel = (lang, k) => ((T[lang] && T[lang].cats[k]) || T.en.cats[k] || k);

/* ---------------- tema y helpers ---------------- */
const CAT_COLORS = { FOOD: "#34C759", TRANSPORT: "#0A84FF", LEISURE: "#BF5AF2", HEALTH: "#FF375F", SUBS: "#FFD426", HOME: "#FF9F0A", SHOPPING: "#64D2FF", OTHER: "#98989E" };
const CAT_KEYS = Object.keys(CAT_COLORS);
const CURRENCIES = { EUR: "€", USD: "$", GBP: "£", MXN: "$", ARS: "$", BRL: "R$", JPY: "¥", CHF: "CHF" };
const RATES = { EUR: 1, USD: 0.92, GBP: 1.17, MXN: 0.054, ARS: 0.0011, BRL: 0.17, JPY: 0.0061, CHF: 1.04 };
const THEMES = {
  light: { bg: "#F2F2F7", panel: "#FFFFFF", panel2: "#EFEFF4", ink: "#1C1C1E", inkSoft: "#8A8A8E", line: "#E4E4E9", lineStrong: "#D1D1D6", green: "#248A3D", greenFill: "#34C759", greenSoft: "#E7F7EC", red: "#D70015", redSoft: "#FDEAE8", gold: "#C77700", chip: "#F0F0F5" },
  dark: { bg: "#14151A", panel: "#1E2027", panel2: "#282B33", ink: "#F3F4F7", inkSoft: "#9AA0AB", line: "#31343D", lineStrong: "#42454F", green: "#3DDC6B", greenFill: "#34C759", greenSoft: "#16351F", red: "#FF6961", redSoft: "#3A1D1B", gold: "#FFD426", chip: "#2A2D35" },
};
const NUM = { fontVariant: ["tabular-nums"] };
const cts = (n) => Math.round((Number(n) || 0) * 100);
const eur = (c) => c / 100;
const fmt = (n, cur) => (CURRENCIES[cur] || "") + (Number(n) || 0).toFixed(2);
const toBase = (a, cur, base) => (a * (RATES[cur] || 1)) / (RATES[base] || 1);
const nn = (v) => { const n = Number(v); return isNaN(n) ? "" : n < 0 ? "0" : v; };
// Fecha local en formato YYYY-MM-DD (toISOString usa UTC y desplaza el día).
const localISO = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const todayISO = () => localISO(new Date());
const notFuture = (d) => (d && d > todayISO() ? todayISO() : d);
const genCode = () => { const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 6; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
function splitEqualCents(tC, n) { if (n <= 0) return []; const b = Math.floor(tC / n), r = tC - b * n; return Array.from({ length: n }, (_, i) => b + (i < r ? 1 : 0)); }
function computeShares(t, ids) {
  const totalC = cts(t.total);
  if (t.splitMethod === "custom") return ids.map((id) => ({ personId: id, cents: cts((t.custom || {})[id] || 0) }));
  if (t.splitMethod === "items") {
    // cada línea puede compartirse entre varias personas (it.sharedBy = [ids]).
    // Compatibilidad: si viene it.assignedTo (una sola persona), se trata como [assignedTo].
    const map = {}; ids.forEach((id) => (map[id] = 0)); let assigned = 0;
    (t.items || []).forEach((it) => {
      let who = Array.isArray(it.sharedBy) && it.sharedBy.length ? it.sharedBy : (it.assignedTo ? [it.assignedTo] : []);
      who = who.filter((id) => map[id] != null);
      if (!who.length) return;
      splitEqualCents(cts(it.price), who.length).forEach((v, i) => (map[who[i]] += v));
      assigned += cts(it.price);
    });
    // lo no asignado + impuestos/propina se reparten entre "el resto" si se indicó, o entre todos
    const rest = totalC - assigned;
    if (rest !== 0) { const restIds = (t.restTo && t.restTo.length) ? t.restTo.filter((id) => map[id] != null) : ids; splitEqualCents(rest, restIds.length).forEach((v, i) => (map[restIds[i]] += v)); }
    return ids.map((id) => ({ personId: id, cents: map[id] }));
  }
  return splitEqualCents(totalC, ids.length).map((v, i) => ({ personId: ids[i], cents: v }));
}
function ticketDebts(t) { if (!t.shared) return []; return computeShares(t, t.participants).filter((s) => s.personId !== t.paidBy && s.cents > 0).map((s) => ({ from: s.personId, to: t.paidBy, cents: s.cents })); }
function pairwiseNet(meId, other, tickets, settlements) { let n = 0; tickets.forEach((t) => ticketDebts(t).forEach((d) => { if (d.from === other && d.to === meId) n += d.cents; if (d.from === meId && d.to === other) n -= d.cents; })); (settlements || []).forEach((s) => { if (s.from === other && s.to === meId) n -= s.cents; if (s.from === meId && s.to === other) n += s.cents; }); return n; }
function myShareCents(t, meId) { if (!t.shared) return t.ownerId === meId ? cts(t.total) : 0; const s = computeShares(t, t.participants).find((x) => x.personId === meId); return s ? s.cents : 0; }
function computeStreak(tickets, meId) { const days = new Set(tickets.filter((t) => t.ownerId === meId).map((t) => t.date)); let n = 0; const d = new Date(); for (;;) { const iso = localISO(d); if (days.has(iso)) { n++; d.setDate(d.getDate() - 1); } else if (n === 0 && iso === todayISO()) d.setDate(d.getDate() - 1); else break; } return n; }
function monthGrid(date) { const y = date.getFullYear(), m = date.getMonth(); const st = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(); const c = []; for (let i = 0; i < st; i++) c.push(null); for (let d = 1; d <= days; d++) c.push(new Date(y, m, d)); return c; }
const monthName = (d, lang) => { const M = { en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], es: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] }; const a = M[lang] || M.en; const s = a[d.getMonth()]; return s.charAt(0).toUpperCase() + s.slice(1) + " " + d.getFullYear(); };
const PCOL = ["#34C759", "#0A84FF", "#BF5AF2", "#FF9F0A", "#FF375F", "#64D2FF", "#5E5CE6", "#FFD426"];
// decodifica base64 -> Uint8Array (para subir imágenes a Supabase Storage)
function decodeBase64(b64) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  b64 = String(b64).replace(/[^A-Za-z0-9+/]/g, "");
  const out = []; let i = 0;
  while (i < b64.length) {
    const e1 = chars.indexOf(b64[i++]), e2 = chars.indexOf(b64[i++]), e3 = chars.indexOf(b64[i++]), e4 = chars.indexOf(b64[i++]);
    const c1 = (e1 << 2) | (e2 >> 4), c2 = ((e2 & 15) << 4) | (e3 >> 2), c3 = ((e3 & 3) << 6) | e4;
    out.push(c1); if (e3 !== -1 && e3 !== 64) out.push(c2); if (e4 !== -1 && e4 !== 64) out.push(c3);
  }
  return new Uint8Array(out);
}

/* ---------------- Groq: OCR (multi-foto), voz→texto, parseo del reparto ---- */
function extractJSON(raw) {
  raw = (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json/gi, "").replace(/```/g, "").trim();
  const a = raw.indexOf("{"), z = raw.lastIndexOf("}");
  if (a === -1 || z === -1) throw new Error("La IA no devolvió datos legibles.");
  return JSON.parse(raw.slice(a, z + 1));
}
async function readReceipt(base64Arr) {
  const prompt = "Eres un extractor de datos de tickets. Estas imágenes son fotos del MISMO ticket (varias tomas para verlo mejor). Combina la info. " +
    "Responde ÚNICAMENTE con un objeto JSON válido, sin texto antes ni después, sin explicaciones ni etiquetas de pensamiento ni ```. " +
    'Formato exacto: {"merchant":"","date":"YYYY-MM-DD","total":0,"tax":0,"currency":"EUR","category":"OTHER","items":[{"name":"","price":0}]}. ' +
    "currency uno de: EUR, USD, GBP, MXN, ARS, BRL, JPY, CHF. category uno de: FOOD, TRANSPORT, LEISURE, HEALTH, SUBS, HOME, SHOPPING, OTHER. " +
    "No inventes cifras. Números con punto decimal y sin símbolo.";
  const content = [{ type: "text", text: prompt }];
  base64Arr.forEach((b) => content.push({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + b } }));
  const out = await callAI("scan", { model: OCR_MODEL, temperature: 0, messages: [{ role: "user", content }] });
  const p = extractJSON(out.choices[0].message.content);
  return { merchant: p.merchant || "", date: notFuture(p.date || todayISO()), total: Number(p.total) || 0, tax: p.tax != null ? Number(p.tax) : null, currency: CURRENCIES[p.currency] ? p.currency : "EUR", category: CAT_KEYS.includes(p.category) ? p.category : "OTHER", items: Array.isArray(p.items) ? p.items.filter((i) => i && i.name).map((i) => ({ id: Math.random().toString(36).slice(2, 8), name: String(i.name).slice(0, 60), price: Number(i.price) || 0, sharedBy: [] })) : [] };
}
async function transcribe(uri) {
  // Leemos el audio como base64 y lo mandamos a la Edge Function, que llama a Groq.
  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const out = await callAI("voice", { model: STT_MODEL, audio: b64 });
  return (out && out.text) || "";
}
async function parseSplit(text, names, items, meName) {
  if (!text.trim()) return null;
  const itemList = (items || []).map((i, n) => n + ": " + i.name + " (" + i.price + ")").join("; ");
  const prompt =
    "Interpreta cómo se reparte un ticket. Persona que habla = \"" + meName + "\" (cuando diga 'yo' se refiere a ella). " +
    "Miembros: [" + names.join(", ") + "]. Líneas del ticket (índice: nombre (precio)): [" + itemList + "]. " +
    "Responde SOLO JSON, sin texto extra ni ```. Formato: " +
    '{"shared":boolean,"mode":"equal"|"items","people":[nombres],"items":[{"index":number,"people":[nombres]}],"restPeople":[nombres],"note":""}. ' +
    "Reglas: si es 'a medias'/'a pachas'/'iguales'/'entre todos' => shared=true, mode=equal, people=todos los implicados (incluye a la persona que habla). " +
    "Si asigna productos concretos a personas (ej: 'el X y el Y a medias, el resto lo pago yo') => shared=true, mode=items; en items pon cada índice de línea con las personas que la comparten; en restPeople pon quién asume lo no mencionado (ej: 'el resto lo pago yo' => restPeople=[persona que habla]). " +
    "Un mismo producto puede compartirse entre varias personas distintas. Usa exactamente los nombres de la lista de miembros. Si es solo para la persona que habla => shared=false. Texto del usuario: " + text;
  try {
    const out = await callAI("split", { model: OCR_MODEL, temperature: 0, messages: [{ role: "user", content: prompt }] });
    return extractJSON(out.choices[0].message.content);
  } catch (e) { return null; }
}
// Sugerir presupuesto por categoría a partir de una descripción del usuario
async function suggestBudget(text, currency) {
  if (!text.trim()) throw new Error("Escribe o graba tu situación primero.");
  const cats = CAT_KEYS.join(", ");
  const prompt =
    "Eres un asesor de presupuesto personal. El usuario describe su situación, sus prioridades de gasto y, a veces, cuánto quiere AHORRAR al mes. " +
    "Devuelve un presupuesto MENSUAL orientativo en " + currency + ". " +
    "Categorías de GASTO exactas: [" + cats + "]. Añade además la clave SAVINGS con el ahorro mensual. " +
    "Responde SOLO un JSON con esas claves y números enteros (sin símbolo de moneda), más una clave \"tips\" con texto. Sin ``` ni texto fuera del JSON. " +
    'Ejemplo: {"FOOD":250,"TRANSPORT":40,"LEISURE":80,"HEALTH":20,"SUBS":15,"HOME":50,"SHOPPING":30,"OTHER":15,"SAVINGS":100,"tips":"..."}. ' +
    "REGLAS IMPORTANTES: " +
    "1) El AHORRO NO es un gasto: si el usuario dice cuánto quiere ahorrar, pon esa cifra en SAVINGS y RÉSTALA del dinero disponible antes de repartir el resto. " +
    "Ejemplo: si dice 'tengo 600 al mes y quiero ahorrar 100', entonces SAVINGS=100 y la suma de las categorías de GASTO debe ser ~500 (no 600). " +
    "2) Si no menciona ahorro, pon SAVINGS=0 y reparte todo el total entre gastos. " +
    "3) Sube las categorías que menciona como habituales (comer fuera, salir con amigos, transporte...) y baja o deja mínimas las que dice que apenas usa. " +
    "4) Si el ahorro que pide no deja dinero suficiente para vivir, ajusta el ahorro a una cifra realista y reparte el resto. " +
    "5) En \"tips\" escribe 3 o 4 frases de consejo práctico y cercano sobre cómo gestionar ese dinero con cabeza, adaptadas a lo que ha contado el usuario (por qué le has dado ese reparto, dónde puede recortar, cómo mantener el ahorro). Tono amable y motivador, en el MISMO idioma del usuario. NO uses emojis. NO uses listas ni guiones, solo frases seguidas. " +
    "Texto del usuario: " + text;
  const resp = await callAI("budget", { model: OCR_MODEL, temperature: 0.3, messages: [{ role: "user", content: prompt }] });
  const p = extractJSON(resp.choices[0].message.content);
  const out = {};
  CAT_KEYS.forEach((c) => { const v = Number(p[c]); if (!isNaN(v) && v >= 0) out[c] = Math.round(v); });
  out.__tips = typeof p.tips === "string" ? p.tips.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, "").trim() : "";
  const sav = Number(p.SAVINGS);
  if (!isNaN(sav) && sav >= 0) out.SAVINGS = Math.round(sav);
  return out;
}
// convierte nombres -> ids de miembro (tolerante a mayúsculas y a "yo/me")
function namesToIds(people, members, meId, meName) {
  const out = [];
  (people || []).forEach((nm) => {
    const s = String(nm).trim().toLowerCase();
    if (s === "yo" || s === "me" || s === "i" || s === (meName || "").toLowerCase()) { if (!out.includes(meId)) out.push(meId); return; }
    const m = members.find((x) => x.name.toLowerCase() === s);
    if (m && !out.includes(m.id)) out.push(m.id);
  });
  return out;
}

/* ---------------- SVG ---------------- */
function sPts(cx, cy, R, r) { const d = [[0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7]]; return d.map((v, i) => (cx + v[0] * (i % 2 ? r : R)) + "," + (cy + v[1] * (i % 2 ? r : R))).join(" "); }
function Logo({ size = 44, bg = "badge", rounded = true }) {
  // Moneda partida (dos mitades) — marca de Splitify
  const S = size, rx = S * 0.25, k = S / 100;
  const cx = 50 * k, cy = 50 * k, r = 30 * k, top = cy - r, bot = cy + r, ox = 3 * k, oy = 2 * k;
  const badge = bg !== "plain";
  return (
    <Svg width={S} height={S} viewBox={"0 0 " + S + " " + S}>
      <Defs>
        <LinearGradient id="spBg" x1="0" y1="0" x2="0.35" y2="1"><Stop offset="0" stopColor="#18C793" /><Stop offset="1" stopColor="#048A5E" /></LinearGradient>
        <RadialGradient id="spGlow" cx="0.3" cy="0.2" r="0.95"><Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.2" /><Stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0" /></RadialGradient>
        <LinearGradient id="spMint" x1="0" y1="0" x2="1" y2="0.15"><Stop offset="0" stopColor="#8CE9BC" /><Stop offset="1" stopColor="#DFFBEC" /></LinearGradient>
        <LinearGradient id="spWhite" x1="0.15" y1="0" x2="0.7" y2="1"><Stop offset="0" stopColor="#FFFFFF" /><Stop offset="1" stopColor="#EDF7F1" /></LinearGradient>
      </Defs>
      {badge ? <><Rect width={S} height={S} rx={rx} fill="url(#spBg)" /><Rect width={S} height={S} rx={rx} fill="url(#spGlow)" /></> : null}
      <G rotation={-14} origin={cx + ", " + cy}>
        <Path d={"M" + cx + " " + top + " A" + r + " " + r + " 0 0 1 " + cx + " " + bot + " L" + cx + " " + top + " Z"} fill="url(#spMint)" translateX={ox} translateY={oy} />
        <Path d={"M" + cx + " " + top + " A" + r + " " + r + " 0 0 0 " + cx + " " + bot + " L" + cx + " " + top + " Z"} fill="url(#spWhite)" translateX={-ox} translateY={-oy} />
      </G>
    </Svg>
  );
}
function Ring({ pct, size = 128, stroke = 12, color, track, value, sub }) { const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct || 0)); return (<View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}><Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}><Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" /><Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c + " " + c} strokeDashoffset={c * (1 - p)} /></Svg><View style={{ alignItems: "center" }}><Text style={[{ fontSize: 21, fontWeight: "800" }, NUM]}>{value}</Text>{sub ? <Text style={{ fontSize: 10.5, opacity: 0.6, marginTop: 2 }}>{sub}</Text> : null}</View></View>); }

/* ---------------- Iconos SVG propios (sin emojis) ---------------- */
function Icon({ name, size = 24, color = "#000", fill = "none", sw = 2 }) {
  const p = { fill: "none", stroke: color, strokeWidth: sw, strokeLinecap: "round", strokeLinejoin: "round" };
  const f = { fill: color, stroke: "none" };
  const P = Path, L = Line;
  const wrap = (ch) => <Svg width={size} height={size} viewBox="0 0 24 24">{ch}</Svg>;
  switch (name) {
    case "home": return wrap(<><P {...p} d="M3 11.5 12 4l9 7.5" /><P {...p} d="M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9" /><P {...p} d="M10 20v-6h4v6" /></>);
    case "friends": return wrap(<><Circle cx="9" cy="8" r="3.2" {...p} /><P {...p} d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" /><Circle cx="17" cy="8.5" r="2.4" {...p} /><P {...p} d="M15.5 14.2c2.6.2 5 2 5 4.8" /></>);
    case "camera": return wrap(<><P {...p} d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><Circle cx="12" cy="13" r="3.4" {...p} /></>);
    case "calendar": return wrap(<><Rect x="3.5" y="5" width="17" height="15" rx="2.5" {...p} /><L x1="3.5" y1="9.5" x2="20.5" y2="9.5" {...p} /><L x1="8" y1="3" x2="8" y2="6.5" {...p} /><L x1="16" y1="3" x2="16" y2="6.5" {...p} /></>);
    case "settings": return wrap(<><Circle cx="12" cy="12" r="3.2" {...p} /><P {...p} d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" /></>);
    case "mic": return wrap(<><Rect x="9" y="3" width="6" height="11" rx="3" {...f} /><P {...p} d="M6 11.5a6 6 0 0 0 12 0" /><L x1="12" y1="17.5" x2="12" y2="21" {...p} /><L x1="8.5" y1="21" x2="15.5" y2="21" {...p} /></>);
    case "stop": return wrap(<Rect x="6" y="6" width="12" height="12" rx="2.5" {...f} />);
    case "up": return wrap(<><P {...p} d="M5 15l7-7 7 7" /></>);
    case "down": return wrap(<><P {...p} d="M5 9l7 7 7-7" /></>);
    case "flame": return wrap(<P {...f} d="M12 2c2 3 .5 4.5 1.5 6 .8 1.2 2.5 1 2.5 3.5A5 5 0 0 1 7 15c0-2 1-3 1.5-4 .6 1 .3 1.8 1 2 .9.3 1.4-.6 1-1.7C9.7 8.6 9 6.5 12 2Z" />);
    case "person": return wrap(<><Circle cx="12" cy="8" r="3.6" {...p} /><P {...p} d="M5 20c0-3.5 3-6 7-6s7 2.5 7 6" /></>);
    case "group": return wrap(<><Circle cx="8.5" cy="9" r="2.8" {...p} /><Circle cx="15.5" cy="9" r="2.8" {...p} /><P {...p} d="M3.5 19c0-2.6 2.2-4.5 5-4.5s5 1.9 5 4.5" /><P {...p} d="M14 14.6c2.5 0 6.5 1.5 6.5 4.4" /></>);
    case "search": return wrap(<><Circle cx="11" cy="11" r="6" {...p} /><L x1="20" y1="20" x2="15.5" y2="15.5" {...p} /></>);
    case "trash": return wrap(<><P {...p} d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" /></>);
    case "link": return wrap(<><P {...p} d="M9 15l6-6M8.5 12.5 7 14a3.5 3.5 0 0 0 5 5l1.5-1.5M15.5 11.5 17 10a3.5 3.5 0 0 0-5-5l-1.5 1.5" /></>);
    case "close": return wrap(<><L x1="6" y1="6" x2="18" y2="18" {...p} /><L x1="18" y1="6" x2="6" y2="18" {...p} /></>);
    case "check": return wrap(<P {...p} d="M5 12.5l4.5 4.5L19 7" />);
    case "eye": return wrap(<><P {...p} d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" /><Circle cx="12" cy="12" r="3" {...p} /></>);
    case "eyeOff": return wrap(<><P {...p} d="M4 4l16 16" /><P {...p} d="M9.5 9.5a3 3 0 0 0 4.2 4.2M6.5 6.7C3.8 8.2 2 12 2 12s3.5 6.5 10 6.5c1.7 0 3.2-.4 4.5-1M12 5.5c6 0 10 6.5 10 6.5s-.9 1.7-2.6 3.3" /></>);
    case "plus": return wrap(<><L x1="12" y1="5" x2="12" y2="19" {...p} /><L x1="5" y1="12" x2="19" y2="12" {...p} /></>);
    case "chevron": return wrap(<P {...p} d="M9 5l7 7-7 7" />);
    case "shop": return wrap(<><P {...p} d="M4 9h16l-1 10a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1L4 9Z" /><P {...p} d="M8 9V6a4 4 0 0 1 8 0v3" /></>);
    case "receipt": return wrap(<><P {...p} d="M6 3h12v18l-2.5-1.5L13 21l-1-1-1 1-2.5-1.5L6 21V3Z" /><L x1="9" y1="8" x2="15" y2="8" {...p} /><L x1="9" y1="12" x2="15" y2="12" {...p} /></>);
    default: return wrap(<Circle cx="12" cy="12" r="8" {...p} />);
  }
}

/* ---------------- pequeños componentes ---------------- */
const shadow = { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 3 };
function Avatar({ name, color, size = 34 }) { return <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color || "#888", alignItems: "center", justifyContent: "center" }}><Text style={{ color: "#fff", fontWeight: "700", fontSize: size * 0.42 }}>{(name || "?").trim().charAt(0).toUpperCase()}</Text></View>; }
function Label({ t, children, noMargin }) { return <Text style={{ fontSize: 12.5, fontWeight: "600", color: t.inkSoft, marginTop: noMargin ? 0 : 18, marginBottom: noMargin ? 0 : 7 }}>{children}</Text>; }
function Input({ t, style, ...p }) { return <TextInput placeholderTextColor={t.inkSoft} style={[{ backgroundColor: t.panel, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, color: t.ink, fontSize: 16, borderWidth: 1, borderColor: t.line }, style]} {...p} />; }
function PassInput({ t, value, onChangeText, placeholder }) {
  const [show, setShow] = useState(false);
  return (
    <View style={{ position: "relative", justifyContent: "center" }}>
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.inkSoft} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false}
        style={{ backgroundColor: t.panel, borderRadius: 12, paddingHorizontal: 14, paddingRight: 52, paddingVertical: 13, color: t.ink, fontSize: 16, borderWidth: 1, borderColor: t.line }} />
      <TouchableOpacity onPress={() => setShow(!show)} style={{ position: "absolute", right: 12, height: 32, width: 32, alignItems: "center", justifyContent: "center" }} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Icon name={show ? "eyeOff" : "eye"} size={20} color={t.inkSoft} />
      </TouchableOpacity>
    </View>
  );
}
function Seg({ t, options, value, onChange }) { return <View style={{ flexDirection: "row", backgroundColor: t.panel2, borderRadius: 11, padding: 3, marginTop: 20 }}>{options.map(([k, l]) => <TouchableOpacity key={k} onPress={() => onChange(k)} style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: "center", backgroundColor: value === k ? t.panel : "transparent" }}><Text style={{ fontWeight: "700", color: t.ink }}>{l}</Text></TouchableOpacity>)}</View>; }
function Section({ t, children, right }) { return <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 24, marginBottom: 12 }}><Text style={{ fontSize: 12, fontWeight: "800", letterSpacing: 0.6, color: t.inkSoft }}>{children}</Text>{right}</View>; }
function Empty({ t, text }) { return <View style={{ borderWidth: 1, borderColor: t.line, borderStyle: "dashed", borderRadius: 14, padding: 24 }}><Text style={{ color: t.inkSoft, textAlign: "center", lineHeight: 20 }}>{text}</Text></View>; }
function Btn({ t, onPress, children, fill, disabled }) { return <TouchableOpacity onPress={onPress} disabled={disabled} style={{ backgroundColor: disabled ? t.line : fill || t.greenFill, borderRadius: 14, paddingVertical: 15, alignItems: "center" }}><Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>{children}</Text></TouchableOpacity>; }

/* ============================================================================
   APP raíz — sesión + navegación entre Auth / Spaces / Space
   ========================================================================== */
export default function App() {
  const [ready, setReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [seenIntro, setSeenIntro] = useState(true);
  const [langChosen, setLangChosen] = useState(true);
  const [session, setSession] = useState(null);
  const [theme, setTheme] = useState("light");
  const [lang, setLang] = useState("es");
  const [baseCur, setBaseCur] = useState("EUR");
  const [currentSpace, setCurrentSpace] = useState(null); // {id,name,code}
  const [pendingCode, setPendingCode] = useState(null);
  const [recovery, setRecovery] = useState(false);   // sesión de recuperación activa -> pantalla nueva contraseña
  const [resetError, setResetError] = useState("");  // p.ej. enlace caducado
  const [justReset, setJustReset] = useState(false); // tras cambiar la contraseña -> abrir "Iniciar sesión"
  const t = THEMES[theme];
  const L = useCallback((k, v) => tr(lang, k, v), [lang]);
  const url = Linking.useURL();

  useEffect(() => {
    (async () => {
      const [th, lg, bc, intro, langc] = await Promise.all([AsyncStorage.getItem("theme"), AsyncStorage.getItem("lang"), AsyncStorage.getItem("baseCur"), AsyncStorage.getItem("seenIntro"), AsyncStorage.getItem("langChosen")]);
      if (th) setTheme(th); if (lg) setLang(lg); if (bc) setBaseCur(bc);
      setSeenIntro(intro === "1"); setLangChosen(langc === "1");
      const { data } = await supabase.auth.getSession(); setSession(data.session); setReady(true);
      if (data.session && data.session.user) registerPush(data.session.user.id);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); if (s && s.user) registerPush(s.user.id); });
    return () => sub.subscription.unsubscribe();
  }, []);
  useEffect(() => { if (url) { try { const { queryParams } = Linking.parse(url); if (queryParams && queryParams.code) setPendingCode(String(queryParams.code).toUpperCase()); } catch (e) {} } }, [url]);

  // --- Deep link de recuperación de contraseña (slicify://reset#access_token=...) ---
  useEffect(() => {
    if (!url) return;
    // Supabase manda los datos en el fragmento (#) y a veces en el query (?)
    const hash = url.includes("#") ? url.split("#")[1] : "";
    const query = url.includes("?") ? url.split("?")[1].split("#")[0] : "";
    const p = new URLSearchParams(hash || query);
    const errCode = p.get("error_code") || p.get("error");
    if (errCode === "otp_expired" || errCode === "access_denied") {
      setResetError("expired"); setRecovery(true); return;
    }
    const access_token = p.get("access_token");
    const refresh_token = p.get("refresh_token");
    const type = p.get("type");
    if (type === "recovery" && access_token && refresh_token) {
      supabase.auth.setSession({ access_token, refresh_token })
        .then(() => { setResetError(""); setRecovery(true); })
        .catch(() => { setResetError("expired"); setRecovery(true); });
    }
  }, [url]);

  const setThemeP = (v) => { setTheme(v); AsyncStorage.setItem("theme", v); };
  const setLangP = (v) => { setLang(v); AsyncStorage.setItem("lang", v); };
  const setBaseP = (v) => { setBaseCur(v); AsyncStorage.setItem("baseCur", v); };
  const finishIntro = () => { setSeenIntro(true); AsyncStorage.setItem("seenIntro", "1"); };
  const chooseLang = (v) => { setLangP(v); setLangChosen(true); AsyncStorage.setItem("langChosen", "1"); };

  if (showSplash) return <Splash onDone={() => setShowSplash(false)} />;
  if (!ready) return <View style={{ flex: 1, backgroundColor: "#0B1220", alignItems: "center", justifyContent: "center" }}><Logo size={72} /></View>;
  if (!langChosen) return <LangPicker t={t} onPick={chooseLang} />;
  if (!seenIntro) return <Onboarding t={t} L={L} lang={lang} onDone={finishIntro} />;
  // Si venimos de un enlace de recuperación, mostramos la pantalla de nueva contraseña
  if (recovery) return <Auth t={t} L={L} startMode="reset" resetError={resetError} onResetDone={() => { setRecovery(false); setResetError(""); setJustReset(true); }} onEnterApp={() => { setRecovery(false); setResetError(""); }} />;
  if (!session) return <Auth t={t} L={L} startMode={justReset ? "signin" : undefined} justReset={justReset} onUsedReset={() => setJustReset(false)} />;
  const shared = { t, theme, lang, L, baseCur, setThemeP, setLangP, setBaseP, session };
  if (!currentSpace) return <SpacesScreen {...shared} onOpen={setCurrentSpace} pendingCode={pendingCode} clearPending={() => setPendingCode(null)} />;
  return <SpaceApp {...shared} space={currentSpace} onSwitch={() => setCurrentSpace(null)} />;
}

/* ---------------- Selector de idioma (primera vez) ---------------- */
function LangPicker({ t, onPick }) {
  const langs = [
    { code: "es", label: "Español", sub: "Continuar en español" },
    { code: "en", label: "English", sub: "Continue in English" },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: "#0B1220", paddingTop: Platform.OS === "android" ? StatusBar.currentHeight || 24 : 60 }}>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 30 }}>
        <View style={{ alignItems: "center", marginBottom: 40 }}>
          <Logo size={92} />
          <Text style={{ color: "#FFFFFF", fontSize: 26, fontWeight: "800", marginTop: 20, letterSpacing: -0.5 }}>Slicify</Text>
          <Text style={{ color: "#9AA6B8", fontSize: 15, marginTop: 8 }}>Choose your language · Elige tu idioma</Text>
        </View>
        {langs.map((l) => (
          <TouchableOpacity key={l.code} onPress={() => onPick(l.code)} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#141C2B", borderRadius: 16, padding: 18, marginBottom: 12, borderWidth: 1, borderColor: "#1F2A3D" }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: "#FFFFFF", fontSize: 18, fontWeight: "700" }}>{l.label}</Text>
              <Text style={{ color: "#9AA6B8", fontSize: 13, marginTop: 2 }}>{l.sub}</Text>
            </View>
            <View style={{ transform: [{ rotate: "0deg" }] }}><Icon name="chevron" size={20} color="#34C759" /></View>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

/* ---------------- Splash animado ---------------- */
function Splash({ onDone }) {
  const logoOp = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.72)).current;
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;
  const wordOp = useRef(new Animated.Value(0)).current;
  const wordLift = useRef(new Animated.Value(18)).current;
  const tagOp = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const done = useRef(false);

  useEffect(() => {
    const finish = () => { if (!done.current) { done.current = true; onDone(); } };
    // Red de seguridad: pase lo que pase, la app entra a los 4 s.
    const failsafe = setTimeout(finish, 4000);

    // IMPORTANTE: todas las animaciones usan el driver nativo (solo opacidad
    // y transform). Mezclar drivers o animar letterSpacing rompe Android.
    Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOp, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.spring(logoScale, { toValue: 1, friction: 7, tension: 55, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(ring1, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([
          Animated.delay(220),
          Animated.timing(ring2, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.delay(160),
          Animated.parallel([
            Animated.timing(wordOp, { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.timing(wordLift, { toValue: 0, duration: 680, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          ]),
        ]),
      ]),
      Animated.timing(tagOp, { toValue: 1, duration: 460, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.delay(520),
      Animated.timing(fade, { toValue: 0, duration: 420, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]).start(finish);

    return () => clearTimeout(failsafe);
  }, []);

  const ringStyle = (v) => ({
    position: "absolute", width: 130, height: 130, borderRadius: 65,
    borderWidth: 1.5, borderColor: "#2AD3A0",
    opacity: v.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.45, 0] }),
    transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 2.6] }) }],
  });

  return (
    <View style={{ flex: 1, backgroundColor: "#070C16", alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={{ opacity: fade, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={{ position: "absolute", width: 300, height: 300, borderRadius: 150, backgroundColor: "#16C793", opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0, 0.16] }), transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.5] }) }] }} />
        <Animated.View style={ringStyle(ring1)} />
        <Animated.View style={ringStyle(ring2)} />
        <Animated.View style={{ opacity: logoOp, transform: [{ scale: logoScale }] }}><Logo size={104} /></Animated.View>
        <Animated.Text style={{ marginTop: 26, fontSize: 34, fontWeight: "800", color: "#FFFFFF", letterSpacing: 0.5, opacity: wordOp, transform: [{ translateY: wordLift }] }}>Slicify</Animated.Text>
        <Animated.Text style={{ marginTop: 10, fontSize: 13, fontWeight: "600", color: "#7C8AA0", letterSpacing: 0.5, opacity: tagOp }}>Split · Track · Save</Animated.Text>
      </Animated.View>
    </View>
  );
}

/* ---------------- Onboarding / tutorial (primera vez) ---------------- */
function Onboarding({ t, L, lang, onDone }) {
  const [i, setI] = useState(0);
  const slides = (ONBOARD[lang] || ONBOARD.es);
  const s = slides[i];
  const next = () => (i < slides.length - 1 ? setI(i + 1) : onDone());
  const back = () => (i > 0 ? setI(i - 1) : null);
  const HERO = ["#0B1220", t.greenFill, "#0A84FF", "#BF5AF2", t.greenFill];
  const heroBg = HERO[i] || t.greenFill;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === "android" ? StatusBar.currentHeight || 24 : 52 }}>
      <StatusBar barStyle={t.ink === "#F3F4F7" ? "light-content" : "dark-content"} />
      {/* barra superior: atrás + saltar */}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, height: 44 }}>
        {i > 0 ? <TouchableOpacity onPress={back} style={{ padding: 8, flexDirection: "row", alignItems: "center" }}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron" size={20} color={t.inkSoft} /></View></TouchableOpacity> : <View style={{ width: 40 }} />}
        <TouchableOpacity onPress={onDone} style={{ padding: 8 }}><Text style={{ color: t.inkSoft, fontWeight: "600" }}>{L("skip")}</Text></TouchableOpacity>
      </View>

      {/* héroe grande con color */}
      <View style={{ flex: 1, paddingHorizontal: 24 }}>
        <View style={{ flex: 1, borderRadius: 30, backgroundColor: heroBg, alignItems: "center", justifyContent: "center", ...shadow }}>
          <View style={{ width: 116, height: 116, borderRadius: 30, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" }}>
            {i === 0 ? <Logo size={92} bg="plain" /> : <Icon name={s.icon} size={60} color="#FFFFFF" />}
          </View>
        </View>
        {/* texto */}
        <View style={{ paddingTop: 30, paddingBottom: 8, minHeight: 168 }}>
          <Text style={{ fontSize: 13, fontWeight: "800", color: t.green, letterSpacing: 1 }}>{("0" + (i + 1)).slice(-2)} / {("0" + slides.length).slice(-2)}</Text>
          <Text style={{ fontSize: 28, fontWeight: "800", color: t.ink, marginTop: 8, letterSpacing: -0.6 }}>{s.title}</Text>
          <Text style={{ fontSize: 16, color: t.inkSoft, marginTop: 12, lineHeight: 24 }}>{s.body}</Text>
        </View>
      </View>

      {/* puntos + botón */}
      <View style={{ flexDirection: "row", justifyContent: "center", marginBottom: 18 }}>
        {slides.map((_, n) => <View key={n} style={{ width: n === i ? 26 : 8, height: 8, borderRadius: 4, marginHorizontal: 3, backgroundColor: n === i ? t.greenFill : t.line }} />)}
      </View>
      <View style={{ paddingHorizontal: 24, paddingBottom: 46 }}>
        <Btn t={t} onPress={next}>{i < slides.length - 1 ? L("next") : L("start")}</Btn>
      </View>
    </View>
  );
}
const ONBOARD = {
  es: [
    { title: "Bienvenido a Slicify", body: "Fotografía un ticket y deja que la IA lo lea. Tú decides si es tuyo o para compartir, sobre la marcha.", icon: "receipt" },
    { title: "Foto y listo", body: "Haz una o varias fotos del ticket. La IA saca el comercio, la fecha, el total y los productos por ti.", icon: "camera" },
    { title: "Reparte como quieras", body: "A medias, entre varios o producto por producto. Dilo por texto o por voz y Slicify calcula quién debe qué.", icon: "group" },
    { title: "Espacios compartidos", body: "Crea un espacio, comparte el código y todos veréis los mismos gastos y balances en tiempo real.", icon: "friends" },
    { title: "¡Empecemos!", body: "Crea tu cuenta, monta tu primer espacio y añade tu primer ticket. Es más rápido de lo que parece.", icon: "check" },
  ],
  en: [
    { title: "Welcome to Slicify", body: "Snap a receipt and let AI read it. You decide on the spot whether it's yours or shared.", icon: "receipt" },
    { title: "Just take a photo", body: "Take one or more photos of the receipt. AI pulls the merchant, date, total and items for you.", icon: "camera" },
    { title: "Split any way", body: "Evenly, among several, or item by item. Say it by text or voice and Slicify works out who owes what.", icon: "group" },
    { title: "Shared spaces", body: "Create a space, share the code, and everyone sees the same expenses and balances in real time.", icon: "friends" },
    { title: "Let's go!", body: "Create your account, set up your first space and add your first receipt. It's quicker than it looks.", icon: "check" },
  ],
};

/* ---------------- Auth (Supabase) ---------------- */
/* ---------------- Acuerdo de servicio (términos) ---------------- */
function TermsModal({ t, L, onClose }) {
  const secs = (L("save") === "Save" ? TERMS.en : TERMS.es);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "88%" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, paddingBottom: 8 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: t.ink }}>{secs.title}</Text>
            <TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4 }}>
            <Text style={{ fontSize: 12, color: t.inkSoft, marginBottom: 14 }}>{secs.updated}</Text>
            {secs.items.map((it, i) => (
              <View key={i} style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: t.ink, marginBottom: 5 }}>{it.h}</Text>
                <Text style={{ fontSize: 13.5, color: t.inkSoft, lineHeight: 20 }}>{it.b}</Text>
              </View>
            ))}
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
function PrivacyModal({ t, L, onClose }) {
  const secs = (L("save") === "Save" ? PRIVACY.en : PRIVACY.es);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "88%" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, paddingBottom: 8 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: t.ink }}>{secs.title}</Text>
            <TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 4 }}>
            <Text style={{ fontSize: 12, color: t.inkSoft, marginBottom: 14 }}>{secs.updated}</Text>
            {secs.items.map((it, i) => (
              <View key={i} style={{ marginBottom: 16 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: t.ink, marginBottom: 5 }}>{it.h}</Text>
                <Text style={{ fontSize: 13.5, color: t.inkSoft, lineHeight: 20 }}>{it.b}</Text>
              </View>
            ))}
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
const PRIVACY = {
  es: {
    title: "Política de privacidad",
    updated: "Última actualización: julio 2026 · Resumen sencillo, no sustituye asesoramiento legal.",
    items: [
      { h: "1. Quién trata tus datos", b: "Slicify (la app) es responsable de los datos que introduces. Para prestarte el servicio usamos Supabase (base de datos y autenticación) y Groq (lectura de tickets por IA)." },
      { h: "2. Qué datos recogemos", b: "Tu correo y nombre al registrarte; las fotos de tickets que subes y los datos que la IA extrae de ellas (comercio, fecha, importe, productos); los gastos, espacios y saldos que creas; y tu preferencia sobre correos comerciales." },
      { h: "3. Para qué los usamos", b: "Para que la app funcione: guardar tus tickets, calcular los repartos, mostrar tus balances y presupuestos, y enviarte correos del servicio (verificación y recuperación de contraseña). Si lo aceptaste, también novedades como máximo una vez al mes." },
      { h: "4. Inteligencia artificial", b: "Cuando escaneas un ticket o usas la voz, la imagen o el texto se envían a Groq para procesarlos. No se usan para entrenar modelos con tu identidad. Los cálculos de dinero los hace la app, no la IA." },
      { h: "5. Con quién se comparten", b: "Los miembros de un espacio ven los gastos y saldos de ese espacio. Fuera de eso, no vendemos ni cedemos tus datos a terceros con fines publicitarios." },
      { h: "6. Cuánto tiempo se guardan", b: "Mientras tu cuenta esté activa. Si borras tu cuenta, se elimina tu información personal de nuestros sistemas." },
      { h: "7. Tus derechos", b: "Puedes acceder, corregir o borrar tus datos. El borrado lo haces tú mismo desde Ajustes > Eliminar cuenta. También puedes darte de baja de los correos comerciales cuando quieras." },
      { h: "8. Seguridad", b: "Usamos conexiones cifradas y almacenamiento seguro. Ninguna clave de IA se guarda dentro de la app: las llamadas pasan por un servidor propio." },
      { h: "9. Contacto", b: "Para cualquier duda sobre tus datos, escríbenos al correo de soporte de la app." },
    ],
  },
  en: {
    title: "Privacy Policy",
    updated: "Last updated: July 2026 · Plain-language summary, not legal advice.",
    items: [
      { h: "1. Who handles your data", b: "Slicify (the app) is responsible for the data you enter. To run the service we use Supabase (database and auth) and Groq (AI receipt reading)." },
      { h: "2. What we collect", b: "Your email and name at signup; the receipt photos you upload and the data AI extracts from them (merchant, date, amount, items); the expenses, spaces and balances you create; and your marketing-email preference." },
      { h: "3. How we use it", b: "To run the app: store your receipts, compute splits, show balances and budgets, and send service emails (verification and password reset). If you opted in, also news at most once a month." },
      { h: "4. Artificial intelligence", b: "When you scan a receipt or use voice, the image or text is sent to Groq to process it. It is not used to train models with your identity. Money calculations are done by the app, not the AI." },
      { h: "5. Who we share with", b: "Members of a space see that space's expenses and balances. Beyond that, we don't sell or share your data with third parties for advertising." },
      { h: "6. How long we keep it", b: "While your account is active. If you delete your account, your personal information is removed from our systems." },
      { h: "7. Your rights", b: "You can access, correct or delete your data. You delete it yourself in Settings > Delete account. You can also unsubscribe from marketing emails anytime." },
      { h: "8. Security", b: "We use encrypted connections and secure storage. No AI key lives inside the app: calls go through our own server." },
      { h: "9. Contact", b: "For any questions about your data, email the app's support address." },
    ],
  },
};
const TERMS = {
  es: {
    title: "Acuerdo de servicio",
    updated: "Última actualización: julio 2026 · Resumen sencillo, no sustituye asesoramiento legal.",
    items: [
      { h: "1. Qué es Slicify", b: "Slicify es una app para leer tickets, dividir gastos entre personas y organizar presupuestos. Al crear una cuenta aceptas estos términos." },
      { h: "2. Tu cuenta", b: "Debes dar un correo válido y verificarlo. Eres responsable de mantener tu contraseña segura y de la actividad de tu cuenta. Debes tener al menos 16 años." },
      { h: "3. Tus datos", b: "Guardamos tu correo, nombre, los tickets que subes (con sus fotos), los gastos y los espacios que creas. Usamos Supabase para almacenarlos de forma segura. No vendemos tus datos a terceros." },
      { h: "4. Inteligencia artificial", b: "Para leer tickets y ayudarte con el reparto y el presupuesto, enviamos el texto o la imagen a un proveedor de IA (Groq). Los cálculos de dinero los hace la app, no la IA. La IA puede equivocarse: revisa siempre los importes antes de guardar." },
      { h: "5. Uso correcto", b: "No uses la app para nada ilegal ni para subir contenido que no te pertenezca. Podemos suspender cuentas que incumplan estas normas." },
      { h: "6. Sin garantías", b: "Slicify se ofrece \"tal cual\". Hacemos lo posible por que funcione bien, pero no garantizamos que esté libre de errores ni que los cálculos sean fiscalmente válidos. No somos responsables de disputas de dinero entre usuarios." },
      { h: "7. Comunicaciones", b: "Te enviaremos correos necesarios para el servicio (verificación, recuperación de contraseña). Si marcas la casilla opcional, también te enviaremos como máximo una vez al mes novedades, mejoras y planes de la app. Puedes darte de baja cuando quieras desde el enlace del correo o en Ajustes." },
      { h: "8. Eliminar tu cuenta", b: "Puedes borrar tu cuenta y tus datos en cualquier momento desde Ajustes. Al hacerlo se elimina tu información personal de nuestros sistemas." },
      { h: "9. Cambios", b: "Podemos actualizar estos términos. Si hay cambios importantes, te avisaremos en la app o por correo." },
    ],
  },
  en: {
    title: "Service Agreement",
    updated: "Last updated: July 2026 · Plain-language summary, not legal advice.",
    items: [
      { h: "1. What Slicify is", b: "Slicify is an app to read receipts, split expenses between people and organize budgets. By creating an account you accept these terms." },
      { h: "2. Your account", b: "You must give a valid email and verify it. You are responsible for keeping your password safe and for activity on your account. You must be at least 16." },
      { h: "3. Your data", b: "We store your email, name, the receipts you upload (with their photos), expenses and the spaces you create. We use Supabase to store them securely. We do not sell your data." },
      { h: "4. Artificial intelligence", b: "To read receipts and help with splitting and budgeting, we send text or images to an AI provider (Groq). Money calculations are done by the app, not the AI. AI can make mistakes: always review amounts before saving." },
      { h: "5. Acceptable use", b: "Don't use the app for anything illegal or to upload content you don't own. We may suspend accounts that break these rules." },
      { h: "6. No warranty", b: "Slicify is provided \"as is\". We try hard to keep it working, but we don't guarantee it's error-free or fiscally valid. We're not responsible for money disputes between users." },
      { h: "7. Communications", b: "We'll send service emails (verification, password reset). If you tick the optional box, we'll also send you app news, improvements and plans at most once a month. You can unsubscribe anytime from the email link or in Settings." },
      { h: "8. Deleting your account", b: "You can delete your account and data anytime from Settings. Doing so removes your personal information from our systems." },
      { h: "9. Changes", b: "We may update these terms. For important changes, we'll notify you in the app or by email." },
    ],
  },
};

function Auth({ t, L, startMode, resetError, onResetDone, onEnterApp, justReset, onUsedReset }) {
  const [mode, setMode] = useState(startMode || "signup"); // signin | signup | forgot | reset
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [pass, setPass] = useState(""); const [pass2, setPass2] = useState("");
  const [err, setErr] = useState(resetError === "expired" ? L("linkExpired") : ""); const [msg, setMsg] = useState(justReset ? L("passChanged") : ""); const [busy, setBusy] = useState(false);
  const [terms, setTerms] = useState(false);      // acepta términos (obligatorio)
  const [marketing, setMarketing] = useState(false); // acepta correos comerciales (opcional)
  const [showTerms, setShowTerms] = useState(false);  // modal con el acuerdo
  const [awaitingVerify, setAwaitingVerify] = useState(false); // registrado, falta confirmar correo
  useEffect(() => { if (justReset && onUsedReset) onUsedReset(); }, []);
  const isSignup = mode === "signup";

  // Si el usuario abre el enlace del correo de recuperación, Supabase emite
  // el evento PASSWORD_RECOVERY: mostramos la pantalla para poner la nueva contraseña.
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") { setMode("reset"); setErr(""); setMsg(""); } });
    return () => sub.subscription.unsubscribe();
  }, []);

  const submit = async () => {
    setErr(""); setMsg(""); setBusy(true);
    try {
      if (isSignup) {
        if (!terms) { setErr(L("mustAccept")); setBusy(false); return; }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password: pass,
          options: { data: { name: name.trim(), marketing_opt_in: marketing, terms_accepted_at: new Date().toISOString() }, emailRedirectTo: "slicify://verified" },
        });
        if (error) throw error;
        // Con "Confirm email" activado en Supabase, NO hay sesión hasta verificar.
        if (data.session) { await supabase.from("profiles").upsert({ id: data.user.id, name: name.trim(), email: email.trim(), marketing_opt_in: marketing }); }
        else { setAwaitingVerify(true); }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pass });
        if (error) {
          // correo aún sin confirmar
          if ((error.message || "").toLowerCase().includes("confirm")) { setAwaitingVerify(true); setBusy(false); return; }
          throw error;
        }
        if (data.user && !data.user.email_confirmed_at && !data.user.confirmed_at) { await supabase.auth.signOut(); setAwaitingVerify(true); }
      }
    } catch (e) { setErr(e.message || "Error"); } finally { setBusy(false); }
  };

  const resendVerify = async () => {
    setErr(""); setMsg("");
    try { await supabase.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: "slicify://verified" } }); setMsg(L("verifyResent")); }
    catch (e) { setMsg(L("verifyResent")); }
  };

  // Enviar correo de recuperación. Por seguridad no revelamos si el correo existe:
  // mostramos siempre el mismo mensaje "si existe una cuenta, te hemos enviado el enlace".
  const sendReset = async () => {
    setErr(""); setMsg("");
    const mail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { setErr(L("errEmail")); return; }
    setBusy(true);
    try {
      await supabase.auth.resetPasswordForEmail(mail, { redirectTo: "slicify://reset" });
      setMsg(L("resetSent"));
    } catch (e) { setMsg(L("resetSent")); } // mismo mensaje pase lo que pase (no filtrar existencia)
    finally { setBusy(false); }
  };

  // Guardar la nueva contraseña (ya con sesión de recuperación activa)
  const changePass = async () => {
    setErr(""); setMsg("");
    if (pass.length < 6) { setErr(L("passPh")); return; }
    if (pass !== pass2) { setErr(L("passMismatch")); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pass });
      if (error) throw error;
      setMsg(L("passChanged")); setPass(""); setPass2("");
      if (onResetDone) { await supabase.auth.signOut(); onResetDone(); setMode("signin"); } else setMode("signin");
    } catch (e) { setErr(e.message || "Error"); } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: t.bg }}>
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: 26, paddingTop: 64, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <StatusBar barStyle={t.ink === "#F3F4F7" ? "light-content" : "dark-content"} />
      <View style={{ alignItems: "center", marginBottom: 8 }}>
        <View style={{ ...shadow, borderRadius: 26, marginBottom: 4 }}><Logo size={84} /></View>
      </View>

      {awaitingVerify ? (
        <>
          <View style={{ alignItems: "center", marginTop: 10 }}>
            <View style={{ width: 72, height: 72, borderRadius: 20, backgroundColor: t.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 18 }}><Icon name="check" size={38} color={t.green} /></View>
            <Text style={{ fontSize: 24, fontWeight: "800", color: t.ink, textAlign: "center" }}>{L("verifyTitle")}</Text>
            <Text style={{ fontSize: 15, color: t.inkSoft, marginTop: 10, textAlign: "center", lineHeight: 22 }}>{L("verifyBody", { email: email.trim() })}</Text>
            <Text style={{ fontSize: 13, color: t.inkSoft, marginTop: 14, textAlign: "center", lineHeight: 19 }}>{L("verifyHint")}</Text>
          </View>
          {msg ? <Text style={{ color: t.green, marginTop: 14, textAlign: "center" }}>{msg}</Text> : null}
          <View style={{ marginTop: 22 }}><TouchableOpacity onPress={resendVerify} style={{ backgroundColor: t.ink, borderRadius: 14, paddingVertical: 15, alignItems: "center" }}><Text style={{ color: t.bg, fontWeight: "700", fontSize: 16 }}>{L("verifyResend")}</Text></TouchableOpacity></View>
          <TouchableOpacity onPress={() => { setAwaitingVerify(false); setMode("signin"); setErr(""); setMsg(""); }} style={{ marginTop: 14, alignItems: "center" }}><Text style={{ color: t.green, fontWeight: "700" }}>{L("backToSignIn")}</Text></TouchableOpacity>
        </>
      ) : mode === "forgot" ? (
        <>
          <Text style={{ fontSize: 26, fontWeight: "800", marginTop: 20, color: t.ink }}>{L("forgotTitle")}</Text>
          <Text style={{ fontSize: 15, color: t.inkSoft, marginTop: 8, lineHeight: 21 }}>{L("forgotSub")}</Text>
          <Label t={t}>{L("email")}</Label><Input t={t} value={email} onChangeText={setEmail} placeholder={L("emailPh")} autoCapitalize="none" keyboardType="email-address" />
          {err ? <Text style={{ color: t.red, marginTop: 12 }}>{err}</Text> : null}
          {msg ? <Text style={{ color: t.green, marginTop: 12, lineHeight: 20 }}>{msg}</Text> : null}
          <View style={{ marginTop: 24 }}><TouchableOpacity onPress={sendReset} disabled={busy} style={{ backgroundColor: t.ink, borderRadius: 14, paddingVertical: 15, alignItems: "center", opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color={t.bg} /> : <Text style={{ color: t.bg, fontWeight: "700", fontSize: 16 }}>{L("sendReset")}</Text>}</TouchableOpacity></View>
          <TouchableOpacity onPress={() => { setMode("signin"); setErr(""); setMsg(""); }} style={{ marginTop: 14, alignItems: "center" }}><Text style={{ color: t.green, fontWeight: "700" }}>{L("backToSignIn")}</Text></TouchableOpacity>
        </>
      ) : mode === "reset" ? (
        resetError === "expired" ? (
          <>
            <Text style={{ fontSize: 26, fontWeight: "800", marginTop: 20, color: t.ink }}>{L("linkExpiredTitle")}</Text>
            <Text style={{ fontSize: 15, color: t.inkSoft, marginTop: 8, lineHeight: 21 }}>{L("linkExpired")}</Text>
            <View style={{ marginTop: 24 }}><TouchableOpacity onPress={() => { if (onResetDone) onResetDone(); setMode("forgot"); setErr(""); }} style={{ backgroundColor: t.ink, borderRadius: 14, paddingVertical: 15, alignItems: "center" }}><Text style={{ color: t.bg, fontWeight: "700", fontSize: 16 }}>{L("requestNew")}</Text></TouchableOpacity></View>
          </>
        ) : (
        <>
          <Text style={{ fontSize: 26, fontWeight: "800", marginTop: 20, color: t.ink }}>{L("newPassTitle")}</Text>
          <Text style={{ fontSize: 15, color: t.inkSoft, marginTop: 8 }}>{L("newPassSub")}</Text>
          <Label t={t}>{L("newPass")}</Label><PassInput t={t} value={pass} onChangeText={setPass} placeholder={L("passPh")} />
          <Label t={t}>{L("repeatPass")}</Label><PassInput t={t} value={pass2} onChangeText={setPass2} placeholder={L("passPh")} />
          {err ? <Text style={{ color: t.red, marginTop: 12 }}>{err}</Text> : null}
          {msg ? <Text style={{ color: t.green, marginTop: 12 }}>{msg}</Text> : null}
          <View style={{ marginTop: 24 }}><TouchableOpacity onPress={changePass} disabled={busy} style={{ backgroundColor: t.ink, borderRadius: 14, paddingVertical: 15, alignItems: "center", opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color={t.bg} /> : <Text style={{ color: t.bg, fontWeight: "700", fontSize: 16 }}>{L("savePass")}</Text>}</TouchableOpacity></View>
          {onEnterApp ? <TouchableOpacity onPress={onEnterApp} style={{ marginTop: 16, alignItems: "center" }}><Text style={{ color: t.green, fontWeight: "700" }}>{L("enterWithout")}</Text></TouchableOpacity> : null}
        </>
        )
      ) : (
        <>
          <Text style={{ fontSize: 28, fontWeight: "800", marginTop: 8, color: t.ink, textAlign: "center", letterSpacing: -0.6 }}>{L("welcome")}</Text>
          <Text style={{ fontSize: 15, color: t.inkSoft, marginTop: 8, textAlign: "center", lineHeight: 21 }}>{L("authSub")}</Text>
          <Seg t={t} options={[["signin", L("signIn")], ["signup", L("signUp")]]} value={mode} onChange={(v) => { setMode(v); setErr(""); setMsg(""); }} />
          {isSignup && (<><Label t={t}>{L("yourName")}</Label><Input t={t} value={name} onChangeText={setName} placeholder={L("namePh")} /></>)}
          <Label t={t}>{L("email")}</Label><Input t={t} value={email} onChangeText={setEmail} placeholder={L("emailPh")} autoCapitalize="none" keyboardType="email-address" />
          <Label t={t}>{L("password")}</Label><PassInput t={t} value={pass} onChangeText={setPass} placeholder={L("passPh")} />
          {!isSignup && <TouchableOpacity onPress={() => { setMode("forgot"); setErr(""); setMsg(""); }} style={{ alignSelf: "flex-end", marginTop: 10 }}><Text style={{ color: t.green, fontWeight: "600", fontSize: 13 }}>{L("forgotLink")}</Text></TouchableOpacity>}
          {isSignup && (
            <View style={{ marginTop: 16 }}>
              <TouchableOpacity onPress={() => setTerms(!terms)} style={{ flexDirection: "row", alignItems: "flex-start", marginBottom: 12 }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: terms ? t.greenFill : t.lineStrong, backgroundColor: terms ? t.greenFill : "transparent", alignItems: "center", justifyContent: "center", marginRight: 10, marginTop: 1 }}>{terms ? <Icon name="check" size={14} color="#fff" /> : null}</View>
                <Text style={{ flex: 1, color: t.inkSoft, fontSize: 13, lineHeight: 19 }}>{L("agreePre")} <Text onPress={() => setShowTerms(true)} style={{ color: t.green, fontWeight: "700" }}>{L("agreeTerms")}</Text>.</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setMarketing(!marketing)} style={{ flexDirection: "row", alignItems: "flex-start" }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: marketing ? t.greenFill : t.lineStrong, backgroundColor: marketing ? t.greenFill : "transparent", alignItems: "center", justifyContent: "center", marginRight: 10, marginTop: 1 }}>{marketing ? <Icon name="check" size={14} color="#fff" /> : null}</View>
                <Text style={{ flex: 1, color: t.inkSoft, fontSize: 13, lineHeight: 19 }}>{L("agreeMarketing")}</Text>
              </TouchableOpacity>
            </View>
          )}
          {err ? <Text style={{ color: t.red, marginTop: 12 }}>{err}</Text> : null}
          {msg ? <Text style={{ color: t.green, marginTop: 12 }}>{msg}</Text> : null}
          <View style={{ marginTop: 20 }}><TouchableOpacity onPress={submit} disabled={busy} style={{ backgroundColor: t.ink, borderRadius: 14, paddingVertical: 15, alignItems: "center", opacity: busy ? 0.6 : 1 }}>{busy ? <ActivityIndicator color={t.bg} /> : <Text style={{ color: t.bg, fontWeight: "700", fontSize: 16 }}>{isSignup ? L("createAccount") : L("signIn")}</Text>}</TouchableOpacity></View>
          <TouchableOpacity onPress={() => { setMode(isSignup ? "signin" : "signup"); setErr(""); setMsg(""); }} style={{ marginTop: 14, alignItems: "center" }}><Text style={{ color: t.inkSoft }}>{isSignup ? L("haveAccount") : L("noAccount")} <Text style={{ color: t.green, fontWeight: "700" }}>{isSignup ? L("signIn") : L("signUp")}</Text></Text></TouchableOpacity>
        </>
      )}
      {showTerms && <TermsModal t={t} L={L} onClose={() => setShowTerms(false)} />}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ---------------- Lista de espacios ---------------- */
function SpacesScreen({ t, L, session, onOpen, pendingCode, clearPending, ...pref }) {
  const [spaces, setSpaces] = useState(null);
  const [showCreate, setShowCreate] = useState(false); const [showJoin, setShowJoin] = useState(false);
  const [name, setName] = useState(""); const [code, setCode] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const { data } = await supabase.from("spaces").select("id,name,code").order("created_at", { ascending: false }); setSpaces(data || []); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (pendingCode) { setCode(pendingCode); setShowJoin(true); } }, [pendingCode]);

  const create = async () => { if (!name.trim()) return; setBusy(true); try { const { data, error } = await supabase.rpc("create_space", { p_name: name.trim(), p_code: genCode() }); if (error) throw error; setShowCreate(false); setName(""); await load(); } catch (e) { Alert.alert("Error", e.message); } finally { setBusy(false); } };
  const join = async () => { if (!code.trim()) return; setBusy(true); try { const { error } = await supabase.rpc("join_space_by_code", { p_code: code.trim().toUpperCase() }); if (error) throw error; setShowJoin(false); setCode(""); clearPending(); await load(); } catch (e) { Alert.alert("Error", e.message === "SPACE_NOT_FOUND" ? "Código no encontrado" : e.message); } finally { setBusy(false); } };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === "android" ? StatusBar.currentHeight || 24 : 52 }}>
      <StatusBar barStyle={pref.theme === "dark" ? "light-content" : "dark-content"} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}><Logo size={30} /><Text style={{ fontSize: 22, fontWeight: "800", color: t.ink, marginLeft: 10 }}>{L("spaces")}</Text></View>
        <TouchableOpacity onPress={() => supabase.auth.signOut()}><Text style={{ color: t.red, fontWeight: "600" }}>{L("signOut")}</Text></TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 0 }}>
        {spaces === null && <ActivityIndicator color={t.green} style={{ marginTop: 30 }} />}
        {spaces && spaces.length === 0 && <View style={{ marginTop: 10 }}><Empty t={t} text={L("noSpaces")} /></View>}
        {spaces && spaces.map((s) => (
          <TouchableOpacity key={s.id} onPress={() => onOpen(s)} style={{ backgroundColor: t.panel, borderRadius: 16, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: t.line, flexDirection: "row", alignItems: "center", ...shadow }}>
            <View style={{ width: 46, height: 46, borderRadius: 13, backgroundColor: t.greenSoft, alignItems: "center", justifyContent: "center" }}><Icon name="group" size={24} color={t.green} /></View>
            <View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontSize: 16, fontWeight: "700", color: t.ink }}>{s.name}</Text><Text style={[{ fontSize: 12.5, color: t.inkSoft }, NUM]}>{s.code}</Text></View>
            <Text style={{ fontSize: 20, color: t.inkSoft }}>›</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 50, flexDirection: "row" }}>
        <TouchableOpacity onPress={() => setShowJoin(true)} style={{ flex: 1, borderWidth: 1, borderColor: t.line, borderRadius: 14, paddingVertical: 14, alignItems: "center", marginRight: 10, backgroundColor: t.panel }}><Text style={{ color: t.ink, fontWeight: "700" }}>{L("joinSpace")}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => setShowCreate(true)} style={{ flex: 1, backgroundColor: t.greenFill, borderRadius: 14, paddingVertical: 14, alignItems: "center" }}><Text style={{ color: "#fff", fontWeight: "800" }}>＋ {L("createSpace")}</Text></TouchableOpacity>
      </View>

      <FormModal t={t} visible={showCreate} title={L("createSpace")} onClose={() => setShowCreate(false)}>
        <Input t={t} value={name} onChangeText={setName} placeholder={L("spaceNamePh")} />
        <View style={{ height: 12 }} /><Btn t={t} onPress={create} disabled={busy}>{L("create")}</Btn>
      </FormModal>
      <FormModal t={t} visible={showJoin} title={L("joinSpace")} onClose={() => { setShowJoin(false); clearPending(); }}>
        <Input t={t} value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder={L("codePh")} autoCapitalize="characters" />
        <View style={{ height: 12 }} /><Btn t={t} onPress={join} disabled={busy}>{L("join")}</Btn>
      </FormModal>
    </View>
  );
}
function FormModal({ t, visible, title, onClose, children }) {
  return (<Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}><View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}><View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 44 }}><View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 12 }}><Text style={{ fontSize: 18, fontWeight: "800", color: t.ink }}>{title}</Text><TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity></View>{children}</View></View></KeyboardAvoidingView></Modal>);
}

/* ============================================================================
   Un espacio: carga datos + realtime + pestañas
   ========================================================================== */
function SpaceApp(props) {
  const { t, L, session, space, onSwitch } = props;
  const [members, setMembers] = useState([]); const [tickets, setTickets] = useState([]); const [settlements, setSettlements] = useState([]);
  const [tab, setTab] = useState("home"); const [adding, setAdding] = useState(false); const [editing, setEditing] = useState(null);
  const [budgets, setBudgets] = useState({});
  // Presupuesto INDEPENDIENTE por espacio y por usuario
  const budgetKey = "budgets:" + space.id + ":" + session.user.id;
  useEffect(() => { (async () => { try { const b = await AsyncStorage.getItem(budgetKey); setBudgets(b ? JSON.parse(b) : {}); } catch (e) { setBudgets({}); } })(); }, [budgetKey]);
  const saveBudgets = (v) => { setBudgets(v); AsyncStorage.setItem(budgetKey, JSON.stringify(v)); };
  const meId = (members.find((m) => m.user_id === session.user.id) || {}).id;

  const load = useCallback(async () => {
    const [mRes, tRes, sRes] = await Promise.all([
      supabase.from("members").select("*").eq("space_id", space.id),
      supabase.from("tickets").select("*").eq("space_id", space.id).order("date", { ascending: false }),
      supabase.from("settlements").select("*").eq("space_id", space.id),
    ]);
    setMembers(mRes.data || []);
    setTickets((tRes.data || []).map((r) => ({ id: r.id, merchant: r.merchant, date: r.date, category: r.category, currency: r.currency, total: Number(r.total), tax: r.tax != null ? Number(r.tax) : null, note: r.note, shared: r.shared, splitMethod: r.split_method, paidBy: r.paid_by, participants: r.participants || [], items: r.items || [], custom: r.custom || {}, restTo: (r.custom && r.custom.restTo) || [], photos: (r.custom && r.custom.photos) || [], ownerId: r.owner_member })));
    setSettlements((sRes.data || []).map((r) => ({ id: r.id, from: r.from_member, to: r.to_member, cents: r.cents, date: r.date })));
  }, [space.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel("sp:" + space.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "tickets", filter: "space_id=eq." + space.id }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "members", filter: "space_id=eq." + space.id }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "settlements", filter: "space_id=eq." + space.id }, load)
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [space.id, load]);

  const invite = async () => { const link = Linking.createURL("/join", { queryParams: { code: space.code } }); try { await Share.share({ message: L("switchSpace") + " " + space.name + " · Slicify\nCódigo: " + space.code + "\n" + link }); } catch (e) {} };

  const ctx = { ...props, members, tickets, settlements, meId, budgets, saveBudgets, reload: load, setTab, space, onEdit: (tk) => setEditing(tk) };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: Platform.OS === "android" ? StatusBar.currentHeight || 24 : 52 }}>
      <StatusBar barStyle={props.theme === "dark" ? "light-content" : "dark-content"} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <TouchableOpacity onPress={onSwitch} style={{ flexDirection: "row", alignItems: "center" }}><Text style={{ fontSize: 20, color: t.ink, marginRight: 6 }}>‹</Text><Text style={{ color: t.inkSoft, fontWeight: "600" }}>{L("switchSpace")}</Text></TouchableOpacity>
        <Text style={{ fontWeight: "800", fontSize: 16, color: t.ink, flex: 1, textAlign: "center" }} numberOfLines={1}>{space.name}</Text>
        <TouchableOpacity onPress={invite} style={{ flexDirection: "row", alignItems: "center" }}><Icon name="link" size={17} color={t.green} /><Text style={{ color: t.green, fontWeight: "700", marginLeft: 5 }}>{L("invite")}</Text></TouchableOpacity>
      </View>

      <View style={{ flex: 1 }}>
        {tab === "home" && <Dashboard {...ctx} onOpenTicket={(tk) => setEditing(tk)} />}
        {tab === "friends" && <Friends {...ctx} />}
        {tab === "calendar" && <History {...ctx} />}
        {tab === "settings" && <SettingsScreen {...ctx} />}
      </View>
      {adding && <AddFlow {...ctx} onClose={() => setAdding(false)} />}
      {editing && <AddFlow {...ctx} editTicket={editing} onClose={() => setEditing(null)} />}
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-around", backgroundColor: t.panel, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 12, paddingBottom: 44, paddingHorizontal: 6 }}>
        <TabBtn t={t} active={tab === "home"} icon="home" l={{ es: "Inicio", en: "Home" }[props.lang] || "Home"} onPress={() => setTab("home")} />
        <TabBtn t={t} active={tab === "friends"} icon="friends" l={L("friends")} onPress={() => setTab("friends")} />
        <TouchableOpacity onPress={() => setAdding(true)} style={{ width: 60, height: 60, borderRadius: 21, backgroundColor: t.greenFill, alignItems: "center", justifyContent: "center", marginTop: -30, ...shadow }}><Icon name="camera" size={28} color="#fff" /></TouchableOpacity>
        <TabBtn t={t} active={tab === "calendar"} icon="calendar" l={L("history")} onPress={() => setTab("calendar")} />
        <TabBtn t={t} active={tab === "settings"} icon="settings" l={L("settings")} onPress={() => setTab("settings")} />
      </View>
    </View>
  );
}
function TabBtn({ t, active, icon, l, onPress }) { return <TouchableOpacity onPress={onPress} style={{ alignItems: "center", width: 64, paddingVertical: 2 }}><Icon name={icon} size={25} color={active ? t.greenFill : t.inkSoft} /><Text style={{ fontSize: 10.5, marginTop: 3, fontWeight: active ? "700" : "500", color: active ? t.ink : t.inkSoft }}>{l}</Text></TouchableOpacity>; }

/* ---------------- Dashboard ---------------- */
function Dashboard(ctx) {
  const { t, L, lang, members, tickets, settlements, budgets, baseCur, meId, setTab, onOpenTicket } = ctx;
  const [catOpen, setCatOpen] = useState(null); // categoría cuyos tickets se muestran
  const now = new Date(); const ym = localISO(now).slice(0, 7);
  const isIou = (k) => k.custom && k.custom.kind === "iou";
  const monthTickets = tickets.filter((k) => (k.date || "").startsWith(ym));
  const monthReceipts = monthTickets.filter((k) => !isIou(k)); // gastos reales (sin pagos sueltos)
  const spent = monthReceipts.reduce((s, k) => s + toBase(eur(myShareCents(k, meId)), k.currency, baseCur), 0);
  const totalBudget = Object.entries(budgets).reduce((a, [k, b]) => a + (k === "SAVINGS" ? 0 : Number(b) || 0), 0) || 0;
  const byCat = {}; monthReceipts.forEach((k) => { const v = toBase(eur(myShareCents(k, meId)), k.currency, baseCur); if (v > 0) byCat[k.category] = (byCat[k.category] || 0) + v; });
  const topCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let owed = 0, iowe = 0; members.filter((m) => m.id !== meId).forEach((m) => { const n = pairwiseNet(meId, m.id, tickets, settlements); if (n > 0) owed += n; else iowe += -n; });
  const streak = computeStreak(tickets, meId);
  return (
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <View><Text style={{ fontSize: 13, color: t.inkSoft }}>{monthName(now, lang)}</Text><Text style={{ fontSize: 20, fontWeight: "800", color: t.ink }}>{L("spentMonth")}</Text></View>
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.chip, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 20 }}><Icon name="flame" size={16} color={t.gold} /><Text style={[{ fontWeight: "700", marginLeft: 5, color: t.ink }, NUM]}>{streak}</Text></View>
      </View>
      <View style={{ backgroundColor: t.panel, borderRadius: 18, padding: 20, flexDirection: "row", alignItems: "center", ...shadow }}>
        <Ring pct={totalBudget ? spent / totalBudget : 0} color={totalBudget && spent > totalBudget ? t.red : t.greenFill} track={t.panel2} value={fmt(spent, baseCur)} sub={totalBudget ? L("ofBudget", { x: fmt(totalBudget, baseCur) }) : L("noBudget")} />
        <View style={{ flex: 1, marginLeft: 16 }}><Text style={{ fontSize: 12, color: t.inkSoft, fontWeight: "600" }}>{L("tickets")}</Text><Text style={[{ fontSize: 22, fontWeight: "800", color: t.ink }, NUM]}>{monthReceipts.length}</Text></View>
      </View>
      <View style={{ flexDirection: "row", marginTop: 14 }}>
        <BalCard t={t} icon="up" tone={t.green} soft={t.greenSoft} label={L("theyOweMe")} value={fmt(eur(owed), baseCur)} onPress={() => setTab("friends")} mr />
        <BalCard t={t} icon="down" tone={t.red} soft={t.redSoft} label={L("iOwe")} value={fmt(eur(iowe), baseCur)} onPress={() => setTab("friends")} />
      </View>
      <Section t={t}>{L("byCategory")}</Section>
      {topCats.length === 0 && <Empty t={t} text={L("emptyMonth")} />}
      {topCats.map(([cat, val]) => { const bud = budgets[cat] || 0; const pct = bud ? val / bud : Math.min(1, val / (spent || 1)); return (
        <TouchableOpacity key={cat} activeOpacity={0.7} onPress={() => setCatOpen(cat)} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}><View style={{ flexDirection: "row", alignItems: "center" }}><View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: CAT_COLORS[cat], marginRight: 7 }} /><Text style={{ fontWeight: "600", color: t.ink }}>{catLabel(lang, cat)}</Text><Icon name="chevron" size={15} color={t.inkSoft} /></View><Text style={[{ color: t.ink }, NUM]}>{fmt(val, baseCur)}{bud ? <Text style={{ color: t.inkSoft }}> / {fmt(bud, baseCur)}</Text> : null}</Text></View>
          <View style={{ height: 8, backgroundColor: t.panel2, borderRadius: 8 }}><View style={{ width: Math.min(100, pct * 100) + "%", height: 8, backgroundColor: pct > 1 ? t.red : CAT_COLORS[cat], borderRadius: 8 }} /></View>
        </TouchableOpacity>); })}
      {catOpen ? <CategoryTickets t={t} L={L} lang={lang} cat={catOpen} tickets={monthReceipts.filter((k) => k.category === catOpen)} baseCur={baseCur} meId={meId} onClose={() => setCatOpen(null)} onOpenTicket={(k) => { setCatOpen(null); if (onOpenTicket) onOpenTicket(k); }} /> : null}
    </ScrollView>
  );
}

/* ---------------- Tickets de una categoría (al tocar en el panel) ---------------- */
function CategoryTickets({ t, L, lang, cat, tickets, baseCur, meId, onClose, onOpenTicket }) {
  const total = tickets.reduce((s, k) => s + eur(myShareCents(k, meId)), 0);
  const sorted = [...tickets].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "80%" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 20, paddingBottom: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ width: 11, height: 11, borderRadius: 4, backgroundColor: CAT_COLORS[cat], marginRight: 9 }} />
              <Text style={{ fontSize: 18, fontWeight: "800", color: t.ink }}>{catLabel(lang, cat)}</Text>
            </View>
            <TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity>
          </View>
          <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
            <Text style={[{ fontSize: 13, color: t.inkSoft }, NUM]}>{L("catTotal", { n: tickets.length, total: fmt(total, baseCur) })}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 8 }}>
            {sorted.length === 0 ? <Empty t={t} text={L("emptyMonth")} /> : sorted.map((k) => (
              <TouchableOpacity key={k.id} onPress={() => onOpenTicket(k)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: t.ink }}>{k.merchant || L("payment")}</Text>
                  <Text style={[{ fontSize: 12.5, color: t.inkSoft, marginTop: 2 }, NUM]}>{k.date}{k.note ? " · " + k.note : ""}</Text>
                </View>
                <Text style={[{ fontSize: 15, fontWeight: "800", color: t.ink }, NUM]}>{fmt(eur(myShareCents(k, meId)), baseCur)}</Text>
              </TouchableOpacity>
            ))}
            <View style={{ height: 20 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
function BalCard({ t, icon, tone, soft, label, value, onPress, mr }) { return <TouchableOpacity onPress={onPress} style={{ flex: 1, backgroundColor: t.panel, borderWidth: 1, borderColor: t.line, borderRadius: 15, padding: 14, marginRight: mr ? 12 : 0 }}><View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: soft, alignItems: "center", justifyContent: "center", marginBottom: 9 }}><Icon name={icon} size={18} color={tone} /></View><Text style={{ fontSize: 11.5, color: t.inkSoft, fontWeight: "600" }}>{label}</Text><Text style={[{ fontSize: 19, fontWeight: "800", color: tone }, NUM]}>{value}</Text></TouchableOpacity>; }

/* ---------------- AddFlow: multi-foto + prompt/voz + review + share ---------------- */
function AddFlow(ctx) {
  const { t, L, lang, members, meId, space, session, reload, onClose, editTicket } = ctx;
  const [step, setStep] = useState(editTicket ? "review" : "capture");
  const [photos, setPhotos] = useState(editTicket && editTicket.photos ? editTicket.photos.map((u) => ({ uri: u, url: u })) : []); // {uri, base64} o {uri, url}
  const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false);
  const [d, setD] = useState(editTicket ? { id: editTicket.id, merchant: editTicket.merchant || "", date: editTicket.date, currency: editTicket.currency, category: editTicket.category, items: editTicket.items || [], tax: editTicket.tax, total: editTicket.total, note: editTicket.note || "" } : null);
  const [promptText, setPromptText] = useState(""); const [recording, setRecording] = useState(false); const [transcribing, setTranscribing] = useState(false); const [parsing, setParsing] = useState(false);
  const [suggestion, setSuggestion] = useState(null);
  const [viewPhoto, setViewPhoto] = useState(null); // uri de la foto ampliada
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const blank = () => ({ id: null, merchant: "", date: todayISO(), currency: "EUR", category: "OTHER", items: [], tax: null, total: 0, note: "" });
  const addPhoto = async (cam) => {
    const perm = cam ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert("⚠️", "Permiso necesario.");
    const r = cam ? await ImagePicker.launchCameraAsync({ quality: 0.4, base64: true }) : await ImagePicker.launchImageLibraryAsync({ quality: 0.4, base64: true });
    if (r.canceled) return; const a = r.assets[0];
    if (a.base64 && a.base64.length > 5400000) return Alert.alert("⚠️", "Foto muy grande, hazla más de cerca.");
    setPhotos((p) => [...p, { uri: a.uri, base64: a.base64 }]);
  };
  const analyze = async () => {
    if (!photos.length) return; setBusy(true);
    try { const res = await readReceipt(photos.map((p) => p.base64)); setD({ ...blank(), ...res }); setStep("review"); }
    catch (e) { if (e instanceof LimitError) { Alert.alert(L("limitTitle"), L("limitScan", { n: e.info.limit }), [{ text: L("manualEntry") || "OK", onPress: () => { setD(blank()); setStep("review"); } }, { text: "OK", style: "cancel" }]); } else { Alert.alert("Error", String(e.message)); } } finally { setBusy(false); }
  };
  const manual = () => { setD(blank()); setStep("review"); };

  const rec = async () => {
    if (recording) { setRecording(false); setTranscribing(true); try { await recorder.stop(); const txt = await transcribe(recorder.uri); setPromptText((p) => (p ? p + " " : "") + txt); } catch (e) { Alert.alert("Error", String(e.message)); } finally { setTranscribing(false); } return; }
    const p = await AudioModule.requestRecordingPermissionsAsync(); if (!p.granted) return Alert.alert("⚠️", "Permiso de micrófono necesario.");
    try { await recorder.prepareToRecordAsync(); recorder.record(); setRecording(true); } catch (e) { Alert.alert("Error", String(e.message)); }
  };

  const goShare = async () => {
    let sug = null;
    const meName = (members.find((m) => m.id === meId) || {}).name || "";
    if (promptText.trim()) { setParsing(true); try { sug = await parseSplit(promptText, members.map((m) => m.name), d.items, meName); } catch (e) {} setParsing(false); }
    setSuggestion(sug); setStep("share");
  };

  const save = async (share) => {
    setSaving(true);
    try {
      // subir fotos nuevas a Supabase Storage y quedarnos con sus URLs
      let photoUrls = editTicket && editTicket.photos ? [...editTicket.photos] : [];
      for (const ph of photos) {
        if (ph.url) { photoUrls.push(ph.url); continue; } // ya subida
        if (!ph.base64) continue;
        const path = space.id + "/" + Date.now() + "_" + Math.random().toString(36).slice(2, 7) + ".jpg";
        const bytes = decodeBase64(ph.base64);
        const up = await supabase.storage.from("tickets").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
        if (!up.error) { const { data } = supabase.storage.from("tickets").getPublicUrl(path); if (data && data.publicUrl) photoUrls.push(data.publicUrl); }
      }
      const row = { space_id: space.id, owner: session.user.id, owner_member: (editTicket && editTicket.ownerId) || meId, merchant: d.merchant, date: notFuture(d.date), category: d.category, currency: d.currency, total: Number(d.total) || 0, tax: d.tax, note: d.note, shared: !!share.shared, split_method: share.splitMethod || "equal", paid_by: share.paidBy || meId, participants: share.participants || [meId], items: (share.items || d.items), custom: { ...(editTicket && editTicket.custom), restTo: share.restTo || [], photos: photoUrls } };
      let error;
      if (editTicket) { ({ error } = await supabase.from("tickets").update(row).eq("id", editTicket.id)); }
      else { ({ error } = await supabase.from("tickets").insert(row)); }
      if (error) { Alert.alert("Error", error.message); setSaving(false); return; }
      await reload(); onClose();
    } catch (e) { Alert.alert("Error", String(e.message)); setSaving(false); }
  };

  const itemsSum = d ? d.items.reduce((s, i) => s + (Number(i.price) || 0), 0) + (Number(d.tax) || 0) : 0;
  const mismatch = d && d.items.length > 0 && Math.abs(itemsSum - Number(d.total)) > 0.05;

  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "92%" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18, paddingBottom: 8 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: t.ink }}>{step === "capture" ? L("newTicket") : step === "share" ? L("howSplit") : L("reviewData")}</Text>
            <TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity>
          </View>

          {step === "capture" && (
            <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 54 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {photos.length > 0 && (<ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>{photos.map((p, i) => (<View key={i} style={{ marginRight: 8 }}><TouchableOpacity activeOpacity={0.8} onPress={() => setViewPhoto(p.uri)}><Image source={{ uri: p.uri }} style={{ width: 90, height: 120, borderRadius: 10 }} /><View style={{ position: "absolute", bottom: 4, right: 4, backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 10, paddingHorizontal: 6, paddingVertical: 3 }}><Icon name="search" size={12} color="#fff" /></View></TouchableOpacity><TouchableOpacity onPress={() => setPhotos((ph) => ph.filter((_, j) => j !== i))} style={{ position: "absolute", top: 4, right: 4, backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 12, width: 22, height: 22, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={13} color="#fff" /></TouchableOpacity></View>))}</ScrollView>)}
              <View style={{ flexDirection: "row" }}>
                <TouchableOpacity onPress={() => addPhoto(true)} style={{ flex: 1, backgroundColor: t.panel, borderRadius: 14, paddingVertical: 18, alignItems: "center", borderWidth: 1, borderColor: t.line, marginRight: 8 }}><Text style={{ fontWeight: "700", color: t.ink }}>{L("takePhoto")}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => addPhoto(false)} style={{ flex: 1, backgroundColor: t.panel, borderRadius: 14, paddingVertical: 18, alignItems: "center", borderWidth: 1, borderColor: t.line }}><Text style={{ fontWeight: "700", color: t.ink }}>{L("pickGallery")}</Text></TouchableOpacity>
              </View>
              {photos.length > 0 && <Text style={{ color: t.inkSoft, fontSize: 12.5, textAlign: "center", marginTop: 10 }}>{L("photosN", { n: photos.length })} · {L("addPhoto")}</Text>}
              <View style={{ height: 14 }} />
              <Btn t={t} onPress={analyze} disabled={!photos.length || busy}>{busy ? "…" : L("analyze")}</Btn>
              {busy && <ActivityIndicator color={t.green} style={{ marginTop: 10 }} />}
              <TouchableOpacity onPress={manual}><Text style={{ color: t.green, textAlign: "center", marginTop: 14, fontWeight: "600" }}>{L("manual")}</Text></TouchableOpacity>
            </ScrollView>
          )}

          {step === "review" && d && (
            <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 54 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {photos.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>{photos.map((p, i) => <TouchableOpacity key={i} activeOpacity={0.8} onPress={() => setViewPhoto(p.uri)}><Image source={{ uri: p.uri }} style={{ width: 70, height: 92, borderRadius: 8, marginRight: 8 }} /></TouchableOpacity>)}</ScrollView>}
              {mismatch && (<View style={{ backgroundColor: t.redSoft, borderRadius: 12, padding: 12, marginBottom: 14 }}><Text style={{ color: t.ink, fontWeight: "600", fontSize: 12.5 }}>⚠️ {L("mismatch", { sum: fmt(itemsSum, d.currency), total: fmt(d.total, d.currency) })}</Text><View style={{ flexDirection: "row", marginTop: 8 }}><TouchableOpacity onPress={() => setStep("capture")} style={{ backgroundColor: t.ink, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginRight: 8 }}><Text style={{ color: t.bg, fontWeight: "700", fontSize: 12 }}>{L("addPhoto")}</Text></TouchableOpacity><TouchableOpacity onPress={analyze} style={{ borderWidth: 1, borderColor: t.line, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 }}><Text style={{ color: t.ink, fontWeight: "700", fontSize: 12 }}>{L("reanalyze")}</Text></TouchableOpacity></View></View>)}

              <Label t={t}>{L("merchant")}</Label><Input t={t} value={d.merchant} onChangeText={(v) => setD({ ...d, merchant: v })} placeholder={L("merchantPh")} />
              <View style={{ flexDirection: "row", alignItems: "flex-end" }}><View style={{ flex: 1 }}><Label t={t}>{L("date")}</Label><Input t={t} value={d.date} onChangeText={(v) => setD({ ...d, date: notFuture(v) })} placeholder="YYYY-MM-DD" /></View><TouchableOpacity onPress={() => setD({ ...d, date: todayISO() })} style={{ marginLeft: 8, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 12, backgroundColor: t.chip }}><Text style={{ color: t.ink, fontWeight: "700" }}>{L("today")}</Text></TouchableOpacity></View>
              <Label t={t}>{L("category")}</Label>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{CAT_KEYS.map((cat) => <TouchableOpacity key={cat} onPress={() => setD({ ...d, category: cat })} style={{ paddingHorizontal: 11, paddingVertical: 7, borderRadius: 20, borderWidth: 1, marginRight: 7, marginBottom: 7, borderColor: d.category === cat ? CAT_COLORS[cat] : t.line, backgroundColor: d.category === cat ? CAT_COLORS[cat] : "transparent" }}><Text style={{ fontSize: 12.5, fontWeight: "600", color: d.category === cat ? "#fff" : t.ink }}>{catLabel(lang, cat)}</Text></TouchableOpacity>)}</View>

              {/* Productos leídos por la IA: editables (nombre y precio) */}
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 18, marginBottom: 6 }}>
                <Label t={t} noMargin>{L("products")}</Label>
                <TouchableOpacity onPress={() => setD({ ...d, items: [...(d.items || []), { id: Math.random().toString(36).slice(2, 8), name: "", price: 0, sharedBy: [] }] })}><Text style={{ color: t.green, fontWeight: "700", fontSize: 13 }}>+ {L("addItem")}</Text></TouchableOpacity>
              </View>
              {(d.items || []).length === 0 ? (
                <Text style={{ fontSize: 12.5, color: t.inkSoft, marginBottom: 4 }}>{L("noItems")}</Text>
              ) : (d.items.map((it, idx) => (
                <View key={it.id || idx} style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
                  <TextInput value={it.name} onChangeText={(v) => { const items = [...d.items]; items[idx] = { ...items[idx], name: v }; setD({ ...d, items }); }} placeholder={L("itemName")} placeholderTextColor={t.inkSoft} style={{ flex: 1, backgroundColor: t.panel, borderRadius: 10, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, paddingVertical: 10, color: t.ink, fontSize: 14, marginRight: 8 }} />
                  <TextInput value={it.price ? String(it.price) : ""} onChangeText={(v) => { const items = [...d.items]; items[idx] = { ...items[idx], price: Number(nn(v)) || 0 }; setD({ ...d, items }); }} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={t.inkSoft} style={[{ width: 78, backgroundColor: t.panel, borderRadius: 10, borderWidth: 1, borderColor: t.line, paddingHorizontal: 10, paddingVertical: 10, color: t.ink, fontSize: 14, textAlign: "right", marginRight: 6 }, NUM]} />
                  <TouchableOpacity onPress={() => setD({ ...d, items: d.items.filter((_, j) => j !== idx) })} style={{ padding: 4 }}><Icon name="close" size={16} color={t.inkSoft} /></TouchableOpacity>
                </View>
              )))}
              {(d.items || []).length > 0 ? <TouchableOpacity onPress={() => setD({ ...d, total: nn(String(d.items.reduce((s, i) => s + (Number(i.price) || 0), 0))) })} style={{ marginBottom: 4 }}><Text style={{ fontSize: 12, color: t.green, fontWeight: "600" }}>{L("useItemsSum", { sum: fmt(d.items.reduce((s, i) => s + (Number(i.price) || 0), 0), d.currency) })}</Text></TouchableOpacity> : null}
              <View style={{ backgroundColor: t.panel, borderRadius: 12, padding: 16, marginTop: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderWidth: 1, borderColor: t.line }}><Text style={{ fontSize: 12, fontWeight: "700", color: t.inkSoft }}>{L("total")}</Text><TextInput style={[{ fontSize: 26, fontWeight: "800", color: t.ink, textAlign: "right", minWidth: 120, padding: 0 }, NUM]} keyboardType="decimal-pad" value={String(d.total || "")} onChangeText={(v) => setD({ ...d, total: nn(v) })} placeholder="0.00" placeholderTextColor={t.inkSoft} /></View>
              <Label t={t}>{L("note")}</Label><Input t={t} value={d.note} onChangeText={(v) => setD({ ...d, note: v })} placeholder={L("notePh")} />

              {/* prompt de reparto: texto + voz */}
              <Label t={t}>{L("micHint")}</Label>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Input t={t} style={{ flex: 1 }} value={promptText} onChangeText={setPromptText} placeholder={L("splitPromptPh")} multiline />
                <TouchableOpacity onPress={rec} style={{ marginLeft: 8, width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: recording ? t.red : t.greenSoft }}><Icon name={recording ? "stop" : "mic"} size={24} color={recording ? "#fff" : t.green} /></TouchableOpacity>
              </View>
              {recording && <Text style={{ color: t.red, fontSize: 12, marginTop: 6 }}>{L("recording")}</Text>}
              {transcribing && <Text style={{ color: t.inkSoft, fontSize: 12, marginTop: 6 }}>{L("transcribing")}</Text>}

              <View style={{ height: 18 }} /><Btn t={t} fill={t.ink} onPress={goShare} disabled={!Number(d.total) || parsing}>{parsing ? L("aiReading") : L("cont")}</Btn>
            </ScrollView>
          )}

          {step === "share" && d && <ShareStep saved={editTicket} t={t} L={L} d={d} members={members} meId={meId} suggestion={suggestion} saving={saving} onBack={() => setStep("review")} onSave={save} />}
        </View>
      </View>
      </KeyboardAvoidingView>
      {viewPhoto && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setViewPhoto(null)}>
          <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" }}>
            <TouchableOpacity onPress={() => setViewPhoto(null)} style={{ position: "absolute", top: 50, right: 20, zIndex: 2, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" }}><Icon name="close" size={22} color="#fff" /></TouchableOpacity>
            <ScrollView maximumZoomScale={4} minimumZoomScale={1} contentContainerStyle={{ flex: 1, alignItems: "center", justifyContent: "center", width: "100%" }} centerContent>
              <Image source={{ uri: viewPhoto }} style={{ width: "94%", height: "80%" }} resizeMode="contain" />
            </ScrollView>
          </View>
        </Modal>
      )}
    </Modal>
  );
}

function ShareStep({ t, L, d, members, meId, suggestion, saved, saving, onBack, onSave }) {
  const others = members.filter((m) => m.id !== meId);
  const meName = (members.find((m) => m.id === meId) || {}).name || "";
  // --- estado inicial derivado de la sugerencia de la IA ---
  const init = useMemo(() => {
    const base = { shared: false, method: "equal", sel: [meId], itemPeople: {}, restTo: [meId] };
    // Editando sin una nueva instrucción: se parte del reparto guardado.
    if (!suggestion && saved && saved.shared) {
      const itemPeople = {}; d.items.forEach((i) => { itemPeople[i.id] = i.sharedBy || []; });
      return { shared: true, method: saved.splitMethod || "equal", sel: saved.participants, itemPeople, restTo: saved.restTo };
    }
    if (!suggestion || !suggestion.shared) return base;
    base.shared = true;
    if (suggestion.mode === "items" && Array.isArray(suggestion.items)) {
      base.method = "items"; const selSet = new Set([meId]); const ip = {};
      suggestion.items.forEach((row) => { const it = d.items[row.index]; if (!it) return; const ids = namesToIds(row.people, members, meId, meName); ids.forEach((x) => selSet.add(x)); ip[it.id] = ids; });
      base.restTo = namesToIds(suggestion.restPeople && suggestion.restPeople.length ? suggestion.restPeople : [meName], members, meId, meName);
      base.restTo.forEach((x) => selSet.add(x));
      base.sel = Array.from(selSet); base.itemPeople = ip;
    } else {
      base.method = "equal"; const ids = namesToIds(suggestion.people && suggestion.people.length ? suggestion.people : [meName], members, meId, meName);
      if (!ids.includes(meId)) ids.unshift(meId); base.sel = ids; base.restTo = ids;
    }
    return base;
  }, [suggestion, members, meId, d.items, meName]);

  const [shared, setShared] = useState(init.shared);
  const [sel, setSel] = useState(init.sel);
  const [method, setMethod] = useState(init.method);
  const [paidBy, setPaidBy] = useState((saved && saved.paidBy) || meId);
  const [itemPeople, setItemPeople] = useState(init.itemPeople); // {itemId: [ids]}
  const [restTo, setRestTo] = useState(init.restTo);
  const nameOf = (id) => (id === meId ? L("me") : (members.find((m) => m.id === id) || {}).name || "?");
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleItem = (itemId, pid) => setItemPeople((m) => { const cur = m[itemId] || []; return { ...m, [itemId]: cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid] }; });
  const toggleRest = (pid) => setRestTo((r) => (r.includes(pid) ? r.filter((x) => x !== pid) : [...r, pid]));

  const items = d.items.map((i) => ({ ...i, sharedBy: itemPeople[i.id] || [] }));
  const pv = { ...d, shared: true, splitMethod: method, participants: sel, paidBy, items, restTo };
  const shares = shared ? computeShares(pv, sel) : [];
  const finish = () => (shared ? onSave({ shared: true, participants: sel, paidBy, splitMethod: method, items, restTo }) : onSave({ shared: false, participants: [meId], paidBy: meId, splitMethod: "equal" }));

  return (
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 54 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {suggestion && suggestion.shared ? <View style={{ backgroundColor: t.greenSoft, borderRadius: 10, padding: 11, marginBottom: 12, flexDirection: "row", alignItems: "center" }}><Icon name="mic" size={15} color={t.green} /><Text style={{ color: t.ink, fontSize: 12.5, marginLeft: 7, flex: 1 }}>{suggestion.mode === "items" ? L("aiItems") : L("aiEqual")}{suggestion.people && suggestion.people.length ? " · " + suggestion.people.join(", ") : ""}</Text></View> : null}
      <View style={{ flexDirection: "row" }}>
        <TouchableOpacity onPress={() => setShared(false)} style={{ flex: 1, padding: 16, borderRadius: 16, borderWidth: 1.5, marginRight: 10, borderColor: !shared ? t.greenFill : t.line, backgroundColor: !shared ? t.greenSoft : t.panel }}><Icon name="person" size={24} color={t.ink} /><Text style={{ fontWeight: "800", marginTop: 8, color: t.ink }}>{L("onlyMe")}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => setShared(true)} style={{ flex: 1, padding: 16, borderRadius: 16, borderWidth: 1.5, borderColor: shared ? t.greenFill : t.line, backgroundColor: shared ? t.greenSoft : t.panel }}><Icon name="group" size={24} color={t.ink} /><Text style={{ fontWeight: "800", marginTop: 8, color: t.ink }}>{L("shared")}</Text></TouchableOpacity>
      </View>
      {!shared && <View style={{ alignItems: "center", paddingVertical: 16 }}><Text style={[{ fontSize: 34, fontWeight: "800", color: t.ink }, NUM]}>{fmt(d.total, d.currency)}</Text></View>}
      {shared && (
        <View>
          <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 16, marginBottom: 10 }}>{L("whoPart")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            <Chip t={t} name={L("me")} color={(members.find((m) => m.id === meId) || {}).color} active={sel.includes(meId)} onPress={() => toggle(meId)} />
            {others.map((m) => <Chip key={m.id} t={t} name={m.name} color={m.color} active={sel.includes(m.id)} onPress={() => toggle(m.id)} />)}
          </View>
          <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 16, marginBottom: 8 }}>{L("method")}</Text>
          <View style={{ flexDirection: "row" }}>{[["equal", L("equal")], ["items", L("perItem")]].map(([k, l], i) => <TouchableOpacity key={k} onPress={() => setMethod(k)} style={{ flex: 1, paddingVertical: 11, borderRadius: 11, borderWidth: 1, marginRight: i < 1 ? 8 : 0, alignItems: "center", borderColor: method === k ? t.ink : t.line, backgroundColor: method === k ? t.ink : "transparent" }}><Text style={{ fontSize: 13, fontWeight: "700", color: method === k ? t.bg : t.ink }}>{l}</Text></TouchableOpacity>)}</View>
          {method === "items" && (
            <View style={{ marginTop: 14 }}>
              {d.items.length === 0 && <Empty t={t} text={L("noLines")} />}
              {d.items.map((it) => (
                <View key={it.id} style={{ marginBottom: 12, backgroundColor: t.panel, borderRadius: 12, padding: 11, borderWidth: 1, borderColor: t.line }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 7 }}><Text style={{ fontWeight: "700", color: t.ink }}>{it.name || "—"}</Text><Text style={[{ color: t.ink, fontWeight: "700" }, NUM]}>{fmt(it.price, d.currency)}</Text></View>
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{sel.map((pid) => { const on = (itemPeople[it.id] || []).includes(pid); return <TouchableOpacity key={pid} onPress={() => toggleItem(it.id, pid)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16, borderWidth: 1, marginRight: 6, marginBottom: 6, borderColor: on ? t.greenFill : t.line, backgroundColor: on ? t.greenSoft : "transparent" }}><Text style={{ fontSize: 12, fontWeight: on ? "700" : "500", color: t.ink }}>{nameOf(pid)}</Text></TouchableOpacity>; })}</View>
                </View>
              ))}
              <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 4, marginBottom: 8 }}>{L("restTo")}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{sel.map((pid) => { const on = restTo.includes(pid); return <TouchableOpacity key={pid} onPress={() => toggleRest(pid)} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16, borderWidth: 1, marginRight: 6, marginBottom: 6, borderColor: on ? t.greenFill : t.line, backgroundColor: on ? t.greenSoft : "transparent" }}><Text style={{ fontSize: 12, fontWeight: on ? "700" : "500", color: t.ink }}>{nameOf(pid)}</Text></TouchableOpacity>; })}</View>
            </View>
          )}
          <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 16, marginBottom: 8 }}>{L("whoPaid")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{sel.map((pid) => <TouchableOpacity key={pid} onPress={() => setPaidBy(pid)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, marginRight: 8, marginBottom: 8, borderColor: paidBy === pid ? t.ink : t.line, backgroundColor: paidBy === pid ? t.ink : "transparent" }}><Text style={{ fontSize: 12.5, fontWeight: "700", color: paidBy === pid ? t.bg : t.ink }}>{nameOf(pid)}</Text></TouchableOpacity>)}</View>
          <View style={{ backgroundColor: t.panel, borderRadius: 12, padding: 14, marginTop: 14, borderWidth: 1, borderColor: t.line }}><Text style={{ fontSize: 11, fontWeight: "800", color: t.inkSoft, marginBottom: 8 }}>{L("summary")}</Text>{shares.map((s) => <View key={s.personId} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 }}><Text style={{ color: t.ink }}>{nameOf(s.personId)}{s.personId === paidBy ? " " + L("paid") : ""}</Text><Text style={[{ fontWeight: "700", color: t.ink }, NUM]}>{fmt(eur(s.cents), d.currency)}</Text></View>)}</View>
        </View>
      )}
      <View style={{ flexDirection: "row", marginTop: 20 }}>
        <TouchableOpacity onPress={onBack} style={{ paddingHorizontal: 22, paddingVertical: 15, borderRadius: 14, borderWidth: 1, borderColor: t.line, marginRight: 10 }}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron" size={18} color={t.ink} /></View></TouchableOpacity>
        <View style={{ flex: 1 }}><Btn t={t} onPress={finish} disabled={(shared && !sel.length) || saving}>{saving ? "…" : L("save")}</Btn></View>
      </View>
    </ScrollView>
  );
}
function Chip({ t, name, color, active, onPress }) { return <TouchableOpacity onPress={onPress} style={{ flexDirection: "row", alignItems: "center", paddingLeft: 6, paddingRight: 12, paddingVertical: 6, borderRadius: 22, borderWidth: 1.5, marginRight: 8, marginBottom: 8, borderColor: active ? t.greenFill : t.line, backgroundColor: active ? t.greenSoft : "transparent" }}><Avatar name={name} color={color} size={24} /><Text style={{ fontSize: 13, fontWeight: "600", marginLeft: 7, color: t.ink }}>{name}</Text>{active ? <View style={{ marginLeft: 6 }}><Icon name="check" size={13} color={t.green} /></View> : null}</TouchableOpacity>; }

/* ---------------- Friends ---------------- */
/* ---------------- Pago suelto (sin ticket) ---------------- */
function PaymentModal({ t, L, space, baseCur, members, meId, session, onClose, onSaved }) {
  const [amount, setAmount] = useState("");
  const [payer, setPayer] = useState(meId);        // quién puso el dinero
  const [forWho, setForWho] = useState([]);        // por quién(es) se pagó
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const nameOf = (id) => (id === meId ? L("me") : (members.find((m) => m.id === id) || {}).name || "?");
  const toggle = (id) => setForWho((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const save = async () => {
    const val = Number(nn(amount));
    if (!val || val <= 0) { Alert.alert("Error", L("payAmountErr")); return; }
    if (!forWho.length) { Alert.alert("Error", L("payForErr")); return; }
    // participantes = pagador + beneficiarios (para que el reparto reste bien)
    const parts = Array.from(new Set([payer, ...forWho]));
    setBusy(true);
    const row = {
      space_id: space.id, owner: session.user.id, owner_member: payer,
      merchant: note.trim() || L("payment"), date: todayISO(), category: "OTHER",
      currency: baseCur || "EUR", total: val, tax: null, note: note.trim(),
      shared: true, split_method: "equal", paid_by: payer, participants: forWho,
      items: [], custom: { kind: "iou" },
    };
    const { error } = await supabase.from("tickets").insert(row);
    setBusy(false);
    if (error) { Alert.alert("Error", error.message); return; }
    onSaved();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 44 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: t.ink }}>{L("newPayment")}</Text>
              <TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12.5, color: t.inkSoft, marginBottom: 14, lineHeight: 18 }}>{L("paySub")}</Text>

            <Label t={t}>{L("payAmount")}</Label>
            <Input t={t} value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" />

            <Label t={t}>{L("payWhoPaid")}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {members.map((m) => <TouchableOpacity key={m.id} onPress={() => setPayer(m.id)} style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18, borderWidth: 1, marginRight: 8, marginBottom: 8, borderColor: payer === m.id ? t.ink : t.line, backgroundColor: payer === m.id ? t.ink : "transparent" }}><Text style={{ fontSize: 13, fontWeight: "700", color: payer === m.id ? t.bg : t.ink }}>{nameOf(m.id)}</Text></TouchableOpacity>)}
            </View>

            <Label t={t}>{L("payForWho")}</Label>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {members.map((m) => { const on = forWho.includes(m.id); return <TouchableOpacity key={m.id} onPress={() => toggle(m.id)} style={{ paddingHorizontal: 13, paddingVertical: 9, borderRadius: 18, borderWidth: 1, marginRight: 8, marginBottom: 8, borderColor: on ? t.greenFill : t.line, backgroundColor: on ? t.greenSoft : "transparent" }}><Text style={{ fontSize: 13, fontWeight: on ? "700" : "500", color: t.ink }}>{nameOf(m.id)}</Text></TouchableOpacity>; })}
            </View>
            <Text style={{ fontSize: 11.5, color: t.inkSoft, marginBottom: 10 }}>{L("payForHint")}</Text>

            <Label t={t}>{L("payNote")}</Label>
            <Input t={t} value={note} onChangeText={setNote} placeholder={L("payNotePh")} />

            {forWho.length > 0 && Number(nn(amount)) > 0 ? (
              <View style={{ backgroundColor: t.greenSoft, borderRadius: 12, padding: 12, marginTop: 12 }}>
                <Text style={{ color: t.ink, fontSize: 13, lineHeight: 19 }}>{L("payPreview", { payer: nameOf(payer), amount: fmt(Number(nn(amount)), baseCur || "EUR"), each: fmt(Number(nn(amount)) / forWho.length, baseCur || "EUR"), n: forWho.length })}</Text>
              </View>
            ) : null}

            <View style={{ marginTop: 18 }}><Btn t={t} onPress={save} disabled={busy}>{busy ? "…" : L("save")}</Btn></View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Friends(ctx) {
  const { t, L, space, members, tickets, settlements, meId, baseCur, reload, session } = ctx;
  const [open, setOpen] = useState(null);
  const [payOpen, setPayOpen] = useState(false);
  const rows = members.filter((m) => m.id !== meId).map((m) => ({ m, net: pairwiseNet(meId, m.id, tickets, settlements) })).sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  const settle = async (id, cents) => {
    const row = cents > 0 ? { space_id: space.id, from_member: id, to_member: meId, cents: Math.abs(cents), date: todayISO() } : { space_id: space.id, from_member: meId, to_member: id, cents: Math.abs(cents), date: todayISO() };
    const { error } = await supabase.from("settlements").insert(row); if (error) Alert.alert("Error", error.message); else reload();
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ fontSize: 22, fontWeight: "800", color: t.ink }}>{L("friends")}</Text>
        <TouchableOpacity onPress={() => setPayOpen(true)} style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.greenSoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 }}><Icon name="plus" size={15} color={t.green} /><Text style={{ color: t.green, fontWeight: "700", marginLeft: 5, fontSize: 13 }}>{L("newPayment")}</Text></TouchableOpacity>
      </View>
      <Text style={[{ fontSize: 12.5, color: t.inkSoft, marginTop: 4 }, NUM]}>{space.code} · {L("membersN", { n: members.length })}</Text>
      {payOpen && <PaymentModal t={t} L={L} space={space} baseCur={baseCur} members={members} meId={meId} session={session} onClose={() => setPayOpen(false)} onSaved={() => { setPayOpen(false); reload(); }} />}
      {rows.length === 0 && <View style={{ marginTop: 24 }}><Empty t={t} text={L("noFriends")} /></View>}
      {rows.map(({ m, net }) => (
        <View key={m.id}>
          <TouchableOpacity onPress={() => setOpen(open === m.id ? null : m.id)} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <Avatar name={m.name} color={m.color} size={42} />
            <View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontWeight: "700", color: t.ink }}>{m.name}</Text><Text style={{ fontSize: 12, color: t.inkSoft }}>{net === 0 ? L("even") : net > 0 ? L("owesYou") : L("youOwe")}</Text></View>
            <Text style={[{ fontWeight: "800", fontSize: 17, color: net === 0 ? t.inkSoft : net > 0 ? t.green : t.red }, NUM]}>{net === 0 ? "—" : fmt(eur(Math.abs(net)), baseCur)}</Text>
          </TouchableOpacity>
          {open === m.id && net !== 0 && <TouchableOpacity onPress={() => settle(m.id, net)} style={{ backgroundColor: t.greenFill, borderRadius: 12, paddingVertical: 12, alignItems: "center", marginVertical: 10 }}><Text style={{ color: "#fff", fontWeight: "800" }}>{L("settle", { x: fmt(eur(Math.abs(net)), baseCur) })}</Text></TouchableOpacity>}
        </View>
      ))}
    </ScrollView>
  );
}

/* ---------------- History ---------------- */
function TicketRow({ t, lang, k, onPress, L }) {
  return (
    <TouchableOpacity onPress={onPress} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <View style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: CAT_COLORS[k.category] + "22", alignItems: "center", justifyContent: "center" }}><View style={{ width: 11, height: 11, borderRadius: 4, backgroundColor: CAT_COLORS[k.category] }} /></View>
      <View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontWeight: "700", color: t.ink }}>{k.merchant || L("receipt")}{k.shared ? "  ⑃" : ""}</Text><Text style={{ fontSize: 11.5, color: t.inkSoft }}>{k.date} · {catLabel(lang, k.category)}{k.note ? " · " + k.note : ""}</Text></View>
      <Text style={[{ fontWeight: "700", fontSize: 15, color: t.ink }, NUM]}>{fmt(k.total, k.currency)}</Text>
    </TouchableOpacity>
  );
}
function History(ctx) {
  const { t, L, lang, tickets, members, meId, baseCur, reload } = ctx;
  const [cursor, setCursor] = useState(new Date()); const [q, setQ] = useState(""); const [sel, setSel] = useState(null);
  const ym = localISO(cursor).slice(0, 7);
  const monthTickets = tickets.filter((k) => (k.date || "").startsWith(ym));
  const byDay = {}; monthTickets.forEach((k) => { byDay[k.date] = (byDay[k.date] || 0) + toBase(eur(myShareCents(k, meId)), k.currency, baseCur); });
  const query = q.trim().toLowerCase();
  const filtered = (query ? tickets.filter((k) => (k.merchant || "").toLowerCase().includes(query) || (k.note || "").toLowerCase().includes(query) || (k.items || []).some((i) => (i.name || "").toLowerCase().includes(query))) : monthTickets);
  const allSorted = [...tickets].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const grid = monthGrid(cursor); const weekdays = (T[lang] || T.en).weekdays;
  const del = (id) => Alert.alert(L("deleteTicket"), L("deleteQ"), [{ text: "✕", style: "cancel" }, { text: "🗑️", style: "destructive", onPress: async () => { await supabase.from("tickets").delete().eq("id", id); setSel(null); reload(); } }]);
  return (
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 56 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: t.ink, marginBottom: 14 }}>{L("history")}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.panel, borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingHorizontal: 12, marginBottom: 16 }}><View style={{ marginRight: 8 }}><Icon name="search" size={18} color={t.inkSoft} /></View><TextInput style={{ flex: 1, color: t.ink, paddingVertical: 11 }} placeholderTextColor={t.inkSoft} value={q} onChangeText={setQ} placeholder={L("searchPh")} />{q ? <TouchableOpacity onPress={() => setQ("")}><Text style={{ color: t.inkSoft }}>✕</Text></TouchableOpacity> : null}</View>
      {!query && (
        <View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}><TouchableOpacity onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} style={{ padding: 6 }}><Text style={{ fontSize: 18, color: t.ink }}>‹</Text></TouchableOpacity><Text style={{ fontWeight: "700", color: t.ink }}>{monthName(cursor, lang)}</Text><TouchableOpacity onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} style={{ padding: 6 }}><Text style={{ fontSize: 18, color: t.ink }}>›</Text></TouchableOpacity></View>
          <View style={{ flexDirection: "row", marginBottom: 6 }}>{weekdays.map((d, i) => <Text key={i} style={{ flex: 1, textAlign: "center", fontSize: 10.5, color: t.inkSoft, fontWeight: "700" }}>{d}</Text>)}</View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{grid.map((cell, i) => { if (!cell) return <View key={i} style={{ width: "14.28%", aspectRatio: 1, padding: 2 }} />; const iso = localISO(cell); const amt = byDay[iso]; const today = iso === todayISO(); return (<View key={i} style={{ width: "14.28%", aspectRatio: 1, padding: 2 }}><View style={{ flex: 1, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: amt ? t.greenSoft : t.panel, borderWidth: today ? 1.5 : 1, borderColor: today ? t.greenFill : t.line }}><Text style={{ fontSize: 11, fontWeight: "600", color: amt ? t.green : t.inkSoft }}>{cell.getDate()}</Text>{amt ? <Text style={[{ fontSize: 8.5, color: t.green, fontWeight: "700" }, NUM]}>{Math.round(amt)}</Text> : null}</View></View>); })}</View>
        </View>
      )}
      <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 18, marginBottom: 8 }}>{query ? L("results") + " (" + filtered.length + ")" : L("monthTickets")}</Text>
      {filtered.length === 0 && <Empty t={t} text={query ? L("nothing") : L("noTickets")} />}
      {filtered.map((k) => <TicketRow key={k.id} t={t} lang={lang} k={k} onPress={() => setSel(k)} L={L} />)}

      {!query && allSorted.length > 0 && (
        <View>
          <Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginTop: 26, marginBottom: 8 }}>{L("allTickets")} ({allSorted.length})</Text>
          {allSorted.map((k) => <TicketRow key={"all" + k.id} t={t} lang={lang} k={k} onPress={() => setSel(k)} L={L} />)}
        </View>
      )}
      {sel && <TicketDetail t={t} L={L} lang={lang} tk={sel} members={members} meId={meId} onClose={() => setSel(null)} onDelete={() => del(sel.id)} onEdit={() => { const tk = sel; setSel(null); ctx.onEdit(tk); }} />}
    </ScrollView>
  );
}
function TicketDetail({ t, L, lang, tk, members, meId, onClose, onDelete, onEdit }) {
  const nameOf = (id) => (id === meId ? L("me") : (members.find((m) => m.id === id) || {}).name || "?");
  const shares = tk.shared ? computeShares(tk, tk.participants) : [];
  const [zoom, setZoom] = useState(null);
  return (
    <Modal animationType="slide" transparent onRequestClose={onClose}><View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}><ScrollView style={{ backgroundColor: t.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "90%" }} contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><TouchableOpacity onPress={onEdit} style={{ flexDirection: "row", alignItems: "center" }}><Icon name="settings" size={16} color={t.green} /><Text style={{ color: t.green, fontWeight: "700", marginLeft: 5 }}>{L("edit")}</Text></TouchableOpacity><TouchableOpacity onPress={onClose}><Icon name="close" size={20} color={t.inkSoft} /></TouchableOpacity></View>
      <View style={{ alignItems: "center", marginTop: 4 }}><Text style={{ fontSize: 20, fontWeight: "800", color: t.ink }}>{tk.merchant || L("receipt")}</Text><Text style={{ fontSize: 12.5, color: t.inkSoft }}>{tk.date} · {catLabel(lang, tk.category)}</Text><Text style={[{ fontSize: 34, fontWeight: "800", color: t.ink, marginTop: 10 }, NUM]}>{fmt(tk.total, tk.currency)}</Text></View>
      {tk.photos && tk.photos.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 16 }}>{tk.photos.map((u, i) => <TouchableOpacity key={i} onPress={() => setZoom(u)}><Image source={{ uri: u }} style={{ width: 90, height: 120, borderRadius: 10, marginRight: 8 }} /></TouchableOpacity>)}</ScrollView>}
      {tk.items && tk.items.length > 0 && <View style={{ backgroundColor: t.panel, borderRadius: 12, padding: 14, marginTop: 16, borderWidth: 1, borderColor: t.line }}>{tk.items.map((i) => <View key={i.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}><Text style={{ color: t.ink }}>{i.name}</Text><Text style={[{ color: t.ink }, NUM]}>{fmt(i.price, tk.currency)}</Text></View>)}</View>}
      {tk.shared && <View style={{ marginTop: 16 }}><Text style={{ fontSize: 12, fontWeight: "800", color: t.inkSoft, marginBottom: 8 }}>{L("splitBy", { name: nameOf(tk.paidBy) })}</Text>{shares.map((s) => <View key={s.personId} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 }}><View style={{ flexDirection: "row", alignItems: "center" }}><Avatar name={nameOf(s.personId)} color={(members.find((m) => m.id === s.personId) || {}).color} size={22} /><Text style={{ marginLeft: 8, color: t.ink }}>{nameOf(s.personId)}</Text></View><Text style={[{ fontWeight: "700", color: t.ink }, NUM]}>{fmt(eur(s.cents), tk.currency)}</Text></View>)}</View>}
      <TouchableOpacity onPress={onDelete} style={{ marginTop: 22, backgroundColor: t.redSoft, borderRadius: 12, paddingVertical: 13, alignItems: "center" }}><View style={{ flexDirection: "row", alignItems: "center" }}><Icon name="trash" size={17} color={t.red} /><Text style={{ color: t.red, fontWeight: "700", marginLeft: 6 }}>{L("deleteTicket")}</Text></View></TouchableOpacity>
    </ScrollView></View>
    {zoom && <Modal transparent animationType="fade" onRequestClose={() => setZoom(null)}><TouchableOpacity activeOpacity={1} onPress={() => setZoom(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)", alignItems: "center", justifyContent: "center" }}><Image source={{ uri: zoom }} style={{ width: "92%", height: "80%", resizeMode: "contain" }} /></TouchableOpacity></Modal>}
    </Modal>
  );
}

/* ---------------- Settings ---------------- */
function BudgetAI({ t, L, baseCur, onSuggest }) {
  const [text, setText] = useState(""); const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false); const [transcribing, setTranscribing] = useState(false);
  const [msg, setMsg] = useState("");
  const [tips, setTips] = useState("");      // consejo completo devuelto por la IA
  const [shown, setShown] = useState("");    // porción ya "escrita"
  const tipsOp = useRef(new Animated.Value(0)).current; // fundido suave del bloque
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  // Efecto de escritura tipo Claude: el texto se revela en pequeñas ráfagas de
  // caracteres, rápido y fluido, con micro-pausas naturales tras la puntuación.
  useEffect(() => {
    if (!tips) { setShown(""); tipsOp.setValue(0); return; }
    setShown("");
    tipsOp.setValue(0);
    Animated.timing(tipsOp, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    let i = 0;
    let timer;
    const tick = () => {
      // avanza de 2 a 4 caracteres por ráfaga (da sensación de "streaming")
      const step = 2 + Math.floor(Math.random() * 3);
      i = Math.min(tips.length, i + step);
      setShown(tips.slice(0, i));
      if (i < tips.length) {
        const ch = tips[i - 1] || "";
        const delay = /[.!?]/.test(ch) ? 140 : /[,;:]/.test(ch) ? 70 : 16;
        timer = setTimeout(tick, delay);
      }
    };
    timer = setTimeout(tick, 160);
    return () => clearTimeout(timer);
  }, [tips]);

  const rec = async () => {
    if (recording) { setRecording(false); setTranscribing(true); try { await recorder.stop(); const txt = await transcribe(recorder.uri); setText((p) => (p ? p + " " : "") + txt); } catch (e) { setMsg(String(e.message)); } finally { setTranscribing(false); } return; }
    const p = await AudioModule.requestRecordingPermissionsAsync(); if (!p.granted) { setMsg("Permiso de micrófono necesario."); return; }
    try { await recorder.prepareToRecordAsync(); recorder.record(); setRecording(true); } catch (e) { setMsg(String(e.message)); }
  };
  const go = async () => {
    setMsg(""); setTips(""); setBusy(true);
    try {
      const sug = await suggestBudget(text, baseCur);
      const advice = sug.__tips || "";
      if (Object.keys(sug).filter((k) => k !== "__tips").length) { onSuggest(sug); setMsg(L("budgetDone")); if (advice) setTips(advice); }
      else setMsg(L("budgetFail"));
    }
    catch (e) { setMsg(e instanceof LimitError ? L("limitBudget", { n: e.info.limit }) : String(e.message)); } finally { setBusy(false); }
  };
  return (
    <View style={{ backgroundColor: t.greenSoft, borderRadius: 14, padding: 14, marginBottom: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 8 }}>
        <Icon name="mic" size={16} color={t.green} />
        <Text style={{ fontSize: 13, fontWeight: "800", color: t.ink, marginLeft: 6 }}>{L("budgetAiTitle")}</Text>
      </View>
      <Text style={{ fontSize: 12.5, color: t.inkSoft, marginBottom: 10, lineHeight: 18 }}>{L("budgetAiSub")}</Text>
      <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
        <TextInput value={text} onChangeText={setText} placeholder={L("budgetAiPh")} placeholderTextColor={t.inkSoft} multiline style={{ flex: 1, backgroundColor: t.panel, borderRadius: 12, borderWidth: 1, borderColor: t.line, paddingHorizontal: 12, paddingVertical: 10, color: t.ink, fontSize: 15, minHeight: 44 }} />
        <TouchableOpacity onPress={rec} style={{ marginLeft: 8, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: recording ? t.red : t.panel, borderWidth: 1, borderColor: recording ? t.red : t.line }}><Icon name={recording ? "stop" : "mic"} size={20} color={recording ? "#fff" : t.green} /></TouchableOpacity>
      </View>
      {recording ? <Text style={{ color: t.red, fontSize: 12, marginTop: 6 }}>{L("recording")}</Text> : null}
      {transcribing ? <Text style={{ color: t.inkSoft, fontSize: 12, marginTop: 6 }}>{L("transcribing")}</Text> : null}
      {msg ? <Text style={{ color: t.green, fontSize: 12.5, marginTop: 8 }}>{msg}</Text> : null}
      {shown ? (
        <Animated.View style={{ opacity: tipsOp, backgroundColor: t.panel, borderRadius: 12, padding: 12, marginTop: 10, borderWidth: 1, borderColor: t.line, transform: [{ translateY: tipsOp.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
            <Icon name="up" size={13} color={t.green} />
            <Text style={{ fontSize: 11, fontWeight: "800", color: t.green, marginLeft: 5 }}>{L("budgetTips")}</Text>
          </View>
          <Text style={{ fontSize: 13.5, color: t.ink, lineHeight: 21 }}>{shown}{shown.length < tips.length ? " ●" : ""}</Text>
        </Animated.View>
      ) : null}
      <View style={{ marginTop: 10 }}>
        <TouchableOpacity onPress={go} disabled={busy || !text.trim()} style={{ backgroundColor: busy || !text.trim() ? t.line : t.green, borderRadius: 12, paddingVertical: 12, alignItems: "center" }}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "800" }}>{L("budgetAiBtn")}</Text>}</TouchableOpacity>
      </View>
    </View>
  );
}
function SettingsScreen(ctx) {
  const { t, L, lang, theme, setThemeP, setLangP, baseCur, setBaseP, budgets, saveBudgets, tickets, meId, space, session } = ctx;
  const [local, setLocal] = useState(budgets);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const totalBud = Object.entries(local).reduce((a, [k, b]) => a + (k === "SAVINGS" ? 0 : Number(b) || 0), 0);
  // Gasto REAL por categoría este mes (los tickets rellenan solos esta columna)
  const ymNow = todayISO().slice(0, 7);
  const spentByCat = {};
  tickets.filter((k) => (k.date || "").startsWith(ymNow) && !(k.custom && k.custom.kind === "iou")).forEach((k) => {
    const v = eur(myShareCents(k, meId)); if (v > 0) spentByCat[k.category] = (spentByCat[k.category] || 0) + v;
  });
  const totalSpent = Object.values(spentByCat).reduce((a, b) => a + b, 0);
  // Borrado de cuenta: pide doble confirmación y llama a una Edge Function que
  // elimina al usuario del sistema. Requisito obligatorio de Apple y Google.
  const doDelete = async () => {
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess && sess.session ? sess.session.access_token : "";
      const res = await fetch(SUPABASE_URL + "/functions/v1/delete-account", { method: "POST", headers: { Authorization: "Bearer " + token } });
      if (!res.ok) throw new Error("No se pudo borrar la cuenta. Inténtalo más tarde.");
      await supabase.auth.signOut();
    } catch (e) { Alert.alert("Error", String(e.message)); }
  };
  const confirmDelete = () => {
    Alert.alert(L("deleteAccount"), L("deleteAccountQ"), [
      { text: L("cancel") || "Cancelar", style: "cancel" },
      { text: L("deleteAccount"), style: "destructive", onPress: () => {
        Alert.alert(L("deleteAccountSure"), L("deleteAccountSure2"), [
          { text: L("cancel") || "Cancelar", style: "cancel" },
          { text: L("deleteConfirm"), style: "destructive", onPress: doDelete },
        ]);
      } },
    ]);
  };
  const exportCSV = async () => { const rows = [["date", "merchant", "category", "total", "currency", "my_share", "shared", "note"]]; tickets.forEach((k) => rows.push([k.date, k.merchant, k.category, k.total, k.currency, eur(myShareCents(k, meId)).toFixed(2), k.shared ? "yes" : "no", k.note || ""])); const csv = rows.map((r) => r.map((x) => '"' + String(x == null ? "" : x).replace(/"/g, '""') + '"').join(",")).join("\n"); try { await Share.share({ message: csv }); } catch (e) {} };
  return (
    <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
      <Text style={{ fontSize: 22, fontWeight: "800", color: t.ink }}>{L("settings")}</Text>
      <Text style={{ fontSize: 12.5, color: t.inkSoft, marginTop: 4 }}>{session.user.email} · {space.name}</Text>
      <Section t={t} right={<TouchableOpacity onPress={() => saveBudgets(local)}><Text style={{ color: t.green, fontWeight: "700" }}>{L("save")}</Text></TouchableOpacity>}>{L("budgets")}</Section>
      <BudgetAI t={t} L={L} baseCur={baseCur} onSuggest={(sug) => { const { __tips, ...nums } = sug; setLocal({ ...local, ...nums }); }} />
      {CAT_KEYS.map((cat) => {
        const bud = Number(local[cat]) || 0;
        const sp = spentByCat[cat] || 0;
        const pct = bud > 0 ? Math.min(1, sp / bud) : 0;
        const over = bud > 0 && sp > bud;
        return (
          <View key={cat} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}><View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: CAT_COLORS[cat], marginRight: 8 }} /><Text style={{ color: t.ink, fontWeight: "600" }}>{catLabel(lang, cat)}</Text></View>
              <View style={{ flexDirection: "row", alignItems: "center" }}><Text style={{ color: t.inkSoft, marginRight: 4 }}>{CURRENCIES[baseCur]}</Text><TextInput style={[{ width: 78, backgroundColor: t.panel, borderRadius: 10, borderWidth: 1, borderColor: t.line, paddingHorizontal: 10, paddingVertical: 8, color: t.ink, textAlign: "right" }, NUM]} keyboardType="decimal-pad" value={local[cat] ? String(local[cat]) : ""} onChangeText={(v) => setLocal({ ...local, [cat]: nn(v) === "" ? 0 : Number(nn(v)) })} placeholder="0" placeholderTextColor={t.inkSoft} /></View>
            </View>
            {(sp > 0 || bud > 0) ? (
              <View style={{ marginTop: 7 }}>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: t.line, overflow: "hidden" }}>
                  <View style={{ height: 5, borderRadius: 3, width: (pct * 100) + "%", backgroundColor: over ? t.red : CAT_COLORS[cat] }} />
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                  <Text style={[{ fontSize: 11, color: over ? t.red : t.inkSoft }, NUM]}>{L("spentOf", { spent: fmt(sp, baseCur), bud: bud > 0 ? fmt(bud, baseCur) : "—" })}</Text>
                  {bud > 0 ? <Text style={[{ fontSize: 11, fontWeight: "700", color: over ? t.red : t.green }, NUM]}>{over ? "+" + fmt(sp - bud, baseCur) : fmt(bud - sp, baseCur) + " " + L("left")}</Text> : null}
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 12 }}><Text style={{ fontWeight: "800", color: t.ink }}>{L("totalBudget")}</Text><View style={{ alignItems: "flex-end" }}><Text style={[{ fontWeight: "800", color: t.ink }, NUM]}>{fmt(totalSpent, baseCur)} / {fmt(totalBud, baseCur)}</Text><Text style={[{ fontSize: 11, color: t.inkSoft, marginTop: 2 }, NUM]}>{L("spentVsBudget")}</Text></View></View>

      <Section t={t}>{L("savingsTitle")}</Section>
      <Text style={{ fontSize: 12.5, color: t.inkSoft, marginBottom: 10, lineHeight: 18 }}>{L("savingsSub")}</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 9 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}><View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: t.greenSoft, alignItems: "center", justifyContent: "center", marginRight: 10 }}><Icon name="up" size={17} color={t.green} /></View><Text style={{ color: t.ink, fontWeight: "700" }}>{L("savingsGoal")}</Text></View>
        <View style={{ flexDirection: "row", alignItems: "center" }}><Text style={{ color: t.inkSoft, marginRight: 4 }}>{CURRENCIES[baseCur]}</Text><TextInput style={[{ width: 84, backgroundColor: t.panel, borderRadius: 10, borderWidth: 1, borderColor: t.line, paddingHorizontal: 10, paddingVertical: 8, color: t.ink, textAlign: "right" }, NUM]} keyboardType="decimal-pad" value={local.SAVINGS ? String(local.SAVINGS) : ""} onChangeText={(v) => setLocal({ ...local, SAVINGS: nn(v) === "" ? 0 : Number(nn(v)) })} placeholder="0" placeholderTextColor={t.inkSoft} /></View>
      </View>
      {local.SAVINGS > 0 ? <View style={{ backgroundColor: t.greenSoft, borderRadius: 12, padding: 12, marginTop: 4 }}><Text style={{ color: t.ink, fontSize: 13, lineHeight: 19 }}>{L("savingsHint", { amount: fmt(local.SAVINGS, baseCur), year: fmt(local.SAVINGS * 12, baseCur) })}</Text></View> : null}
      <Section t={t}>{L("prefs")}</Section>
      <RowSel t={t} label={L("language")} value={lang} options={LANGS.map((l) => [l.code, l.flag + " " + l.name])} onChange={setLangP} />
      <RowSel t={t} label={L("baseCur")} value={baseCur} options={Object.keys(CURRENCIES).map((k) => [k, k + " " + CURRENCIES[k]])} onChange={setBaseP} />
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: t.line }}><Text style={{ fontSize: 14, fontWeight: "600", color: t.ink }}>{L("darkMode")}</Text><TouchableOpacity onPress={() => setThemeP(theme === "dark" ? "light" : "dark")} style={{ width: 48, height: 28, borderRadius: 20, backgroundColor: theme === "dark" ? t.greenFill : t.lineStrong, justifyContent: "center" }}><View style={{ width: 22, height: 22, borderRadius: 20, backgroundColor: "#fff", marginLeft: theme === "dark" ? 23 : 3 }} /></TouchableOpacity></View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: t.line }}><Text style={{ fontSize: 14, fontWeight: "600", color: t.ink }}>{L("exportCSV")}</Text><TouchableOpacity onPress={exportCSV} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: t.line }}><Text style={{ color: t.ink, fontWeight: "700" }}>{L("shareBtn")}</Text></TouchableOpacity></View>
      <TouchableOpacity onPress={() => supabase.auth.signOut()} style={{ marginTop: 20, borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingVertical: 13, alignItems: "center" }}><Text style={{ color: t.red, fontWeight: "600" }}>{L("signOut")}</Text></TouchableOpacity>

      <View style={{ marginTop: 22, flexDirection: "row", justifyContent: "center", flexWrap: "wrap" }}>
        <TouchableOpacity onPress={() => setShowPrivacy(true)}><Text style={{ fontSize: 12.5, color: t.inkSoft, fontWeight: "600" }}>{L("privacyPolicy")}</Text></TouchableOpacity>
        <Text style={{ fontSize: 12.5, color: t.inkSoft, marginHorizontal: 8 }}>·</Text>
        <TouchableOpacity onPress={() => setShowTerms(true)}><Text style={{ fontSize: 12.5, color: t.inkSoft, fontWeight: "600" }}>{L("agreeTerms")}</Text></TouchableOpacity>
      </View>
      <TouchableOpacity onPress={confirmDelete} style={{ marginTop: 14, alignItems: "center", paddingVertical: 8 }}><Text style={{ fontSize: 13, color: t.red, fontWeight: "700" }}>{L("deleteAccount")}</Text></TouchableOpacity>

      <View style={{ alignItems: "center", marginTop: 16 }}><Logo size={30} /><Text style={{ fontSize: 11, color: t.inkSoft, marginTop: 8 }}>Slicify</Text></View>
      {showPrivacy && <PrivacyModal t={t} L={L} onClose={() => setShowPrivacy(false)} />}
      {showTerms && <TermsModal t={t} L={L} onClose={() => setShowTerms(false)} />}
    </ScrollView>
  );
}
function RowSel({ t, label, value, options, onChange }) {
  const [open, setOpen] = useState(false); const cur = (options.find((o) => o[0] === value) || [value, value])[1];
  return (<View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: t.line }}><Text style={{ fontSize: 14, fontWeight: "600", color: t.ink }}>{label}</Text>
    <TouchableOpacity onPress={() => setOpen(true)} style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: t.line, backgroundColor: t.panel }}><Text style={{ color: t.ink, fontWeight: "600" }}>{cur} ▾</Text></TouchableOpacity>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}><TouchableOpacity activeOpacity={1} onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 40 }}><View style={{ backgroundColor: t.panel, borderRadius: 16, paddingVertical: 8 }}>{options.map((o) => <TouchableOpacity key={o[0]} onPress={() => { onChange(o[0]); setOpen(false); }} style={{ paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", justifyContent: "space-between" }}><Text style={{ color: t.ink, fontSize: 16 }}>{o[1]}</Text>{o[0] === value ? <Icon name="check" size={16} color={t.green} /> : null}</TouchableOpacity>)}</View></TouchableOpacity></Modal>
  </View>);
}