<p align="center">
  <img src="docs/banner.png" alt="Slicify: divide gastos a partir de una foto del ticket" width="100%">
</p>

<p align="center">
  <img alt="Expo SDK 57" src="https://img.shields.io/badge/Expo-SDK%2057-000020?logo=expo&logoColor=white">
  <img alt="React Native 0.86" src="https://img.shields.io/badge/React%20Native-0.86-61DAFB?logo=react&logoColor=black">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Auth%20·%20Postgres%20·%20Realtime-3FCF8E?logo=supabase&logoColor=white">
  <img alt="Groq" src="https://img.shields.io/badge/IA-Groq-F55036">
</p>

**Slicify** es una app móvil para controlar gastos y dividir cuentas. Haces una foto del ticket, la IA extrae el comercio, la fecha, el total y los productos, y tú decides cómo se reparte.

## Funciones

- 📸 **Lectura de tickets por IA**, con varias fotos por ticket y aviso si las líneas no cuadran con el total.
- ✂️ **Reparto flexible**: a partes iguales o producto por producto.
- 🎙️ **Reparto por texto o voz**: «a medias entre Marta y yo».
- 👥 **Espacios compartidos** con código de invitación y sincronización en tiempo real.
- 🤝 **Saldos entre amigos**, pagos sueltos y liquidación de deudas.
- 🎯 **Presupuestos mensuales** por categoría, objetivo de ahorro y asistente de IA.
- 🗓️ **Historial** con calendario, buscador y exportación a CSV.
- 🌍 Español e inglés, varias divisas y modo oscuro.

## Capturas

| Bienvenida | Registro | Espacios |
|:---:|:---:|:---:|
| <img src="docs/screenshots/onboarding.png" width="250"> | <img src="docs/screenshots/registro.png" width="250"> | <img src="docs/screenshots/espacios.png" width="250"> |
| **Inicio** | **Amigos** | **Historial** |
| <img src="docs/screenshots/inicio.png" width="250"> | <img src="docs/screenshots/amigos.png" width="250"> | <img src="docs/screenshots/historial.png" width="250"> |
| **Detalle del ticket** | **Reparto por producto** | **Presupuestos** |
| <img src="docs/screenshots/ticket.png" width="250"> | <img src="docs/screenshots/reparto.png" width="250"> | <img src="docs/screenshots/presupuestos.png" width="250"> |

<sub>Capturas de la versión web de la app con datos ficticios.</sub>

## Arquitectura

```mermaid
flowchart LR
  A[App Expo / React Native] -->|sesión y datos| B[(Supabase<br>Auth · Postgres · Storage · Realtime)]
  A -->|token del usuario| C[Edge Function ai-proxy]
  C -->|clave guardada en el servidor| D[Groq<br>visión y Whisper]
  A -->|token del usuario| E[Edge Function delete-account]
  E --> B
```

La clave de Groq no está en la app ni en este repositorio: las llamadas a la IA pasan por una Edge Function.

## Estructura

```
├── App.js                  # Pantallas y lógica de la app
├── supabase.js             # Cliente de Supabase (lee .env.local)
├── assets/                 # Iconos, splash y logo
├── supabase/functions/
│   └── delete-account/     # Borrado de cuenta
├── app.json                # Configuración de Expo
└── eas.json                # Perfiles de compilación
```

## Puesta en marcha

> [!IMPORTANT]
> El repositorio **no incluye** el esquema de la base de datos ni la función `ai-proxy`. Para ejecutar la app completa necesitas crear esas dos piezas en tu propio proyecto de Supabase.

**Requisitos:** Node.js 22, un proyecto de [Supabase](https://supabase.com) y una clave de [Groq](https://console.groq.com).

```bash
git clone https://github.com/jotageerre/ticket-ai.git
cd ticket-ai
npm install
cp .env.example .env.local   # rellena la URL y la anon key de tu proyecto
npx expo run:android         # o: npx expo run:ios
```

### Lo que espera la app del backend

| Pieza | Nombre |
|---|---|
| Tablas | `profiles`, `spaces`, `members`, `tickets`, `settlements`, `ai_usage` |
| Funciones SQL (RPC) | `create_space`, `join_space_by_code` |
| Storage | bucket `tickets` |
| Edge Functions | `ai-proxy` (`kind`: `scan`, `voice`, `budget`; responde `429` al agotar la cuota) y `delete-account` |

Activa **Row Level Security** en todas las tablas y guarda la clave de Groq como secreto de Supabase:

```bash
supabase secrets set GROQ_API_KEY=tu-clave
supabase functions deploy delete-account
```

### Compilar con EAS

`.env.local` no se sube al repositorio, así que define las variables también en EAS:

```bash
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value <url> --visibility plaintext
eas env:create --environment preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon-key> --visibility sensitive
eas build --platform android --profile preview
```
