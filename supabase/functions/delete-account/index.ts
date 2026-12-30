// ============================================================================
// SLICIFY · delete-account
// Borra la cuenta del usuario autenticado y sus datos personales.
// Obligatorio para publicar en Apple App Store y Google Play.
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const SB_URL = Deno.env.get("SUPABASE_URL");
    const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!SB_URL || !SB_SERVICE) return json({ error: "Server not configured" }, 500);

    // Identificar al usuario por su token
    const jwt = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    if (!jwt) return json({ error: "No auth" }, 401);

    const admin = createClient(SB_URL, SB_SERVICE);
    const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userData?.user) return json({ error: "Invalid session" }, 401);
    const uid = userData.user.id;

    // 1) Borrar datos personales asociados. Muchas tablas se limpian solas por
    //    "on delete cascade" al borrar el usuario, pero limpiamos lo propio por si acaso.
    await admin.from("ai_usage").delete().eq("user_id", uid);
    // Sus membresías (los tickets/settlements ligados a esas membresías caen en cascada)
    await admin.from("members").delete().eq("user_id", uid);
    await admin.from("profiles").delete().eq("id", uid);

    // 2) Borrar la cuenta de auth (esto es lo que exige la tienda)
    const { error: delErr } = await admin.auth.admin.deleteUser(uid);
    if (delErr) return json({ error: "delete_failed", detail: delErr.message }, 500);

    return json({ ok: true });
  } catch (e) {
    return json({ error: "exception", detail: String(e) }, 500);
  }
});

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
}