<div align="center">
  <img src="public/mg-logo-sm.webp" alt="Running Tracking MG Logo" width="84" height="84" style="border-radius: 50%;" />
  <h1>Running Tracking</h1>
  <p><strong>Mobile-First Zero-Drift GPS Running Tracker PWA for Grounds &amp; Roads</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js" alt="Next.js" />
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
    <img src="https://img.shields.io/badge/Mapbox_GL_JS-3-000000?style=flat-square&logo=mapbox" alt="Mapbox GL JS" />
    <img src="https://img.shields.io/badge/Supabase-Auth_%26_DB-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  </p>
</div>

---

## Mobile UI Preview

| Live GPS Dashboard | Secure Login |
| :---: | :---: |
| <img src="public/screenshots/dashboard.png" alt="Live GPS Dashboard" width="280" /> | <img src="public/screenshots/login.png" alt="Secure Login" width="280" /> |

---

## Key Features

- **Single-Screen `h-dvh` Mobile Layout**: Fits the compact dark-glass Navbar, flexible HD Satellite Map, centered Action Bar, and Dark Black Glass Telemetry Card on one screen without scrolling.
- **Unlimited Esri HD Satellite Hybrid Map**: Combines ArcGIS `World_Imagery`, `World_Transportation` (road lines), and `World_Boundaries_and_Places` (labels) with `maxZoom: 21` over-zooming, full pan/zoom/rotate gestures, and a floating **Recenter GPS** button.
- **High-Precision 3-Layer Zero-Drift GPS Engine (`src/lib/gpsEngine.ts`)**:
  1. **Accuracy Gate**: Rejects readings with `coords.accuracy > 12m`.
  2. **Dead-Zone & Spike Gate**: Filters stationary drift `< 1.2m` and impossible jumps `> 38 km/h` (`10.5 m/s`) using Haversine distance.
  3. **EMA Smoothing**: Smooths ground turns and curves without zigzag noise.
- **Single-Tap `STOP & SAVE` & Instant Summary**: Tap `START RUN` (5-second countdown) to begin, and tap `STOP & SAVE` once to immediately finish, save, and open the full-screen Post-Run Summary modal.
- **High-Precision Speed & GPS Filtering**:
  - Rejects noisy GPS samples (`coords.accuracy > 20m`) and applies a coordinate low-pass filter (`alpha = 0.65`) with a `>= 2.5m` stationary deadzone.
  - Computes **Current Speed** (`km/h`) over a 5-second sliding GPS window (preventing 1-second jitter spikes) and updates **Max Speed** (`km/h`) only after 3 consecutive sustained moving samples.
  - **Live Telemetry**: Duration (`MM:SS`), Distance (`mtr` under 1 km / `km` at or above 1 km), Current Speed (`km/h`), Max Speed (`km/h`), Avg Speed (`km/h`), and Avg Pace (`min/km`).
- **Active-Run Protections**:
  - **Screen Wake Lock (`navigator.wakeLock`)**: Keeps the screen awake during active runs and automatically re-acquires the lock when returning to the tab.
  - **Accidental Back / Tab-Close Guard**: Intercepts `beforeunload` and browser `popstate` back navigation while running so active runs are never lost accidentally.
  - **Silent Web Audio Keep-Alive**: Maintains an active low-gain `AudioContext` during runs so mobile browsers keep `speechSynthesis` voice coaching and GPS timers responsive.
- **Profile, Run History & Cloud Sync**: View/Edit profile with `256x256` JPEG avatar compression, date-grouped run history with per-run full-screen `RunSummaryModal` (including interactive route replay and `1080×1350` JPEG summary card sharing), and automatic Supabase cloud sync across devices.
- **Installable Web/PWA (`https://running-tracking-fawn.vercel.app`)**: Configured with `public/manifest.json`, `192x192` & `512x512` PNG icons, and `public/sw.js` for standalone Add to Home Screen support.

---

## Dual Running Modes (`5 KM` & `Unlimited`)

### 1. `5 KM` Mode (Default — 25-Minute Ground Exam Target)
- **Minute-Only Voice Coach (`speechSynthesis`):** Speaks whole minutes only (never seconds) through a sequential collision-free speech queue (`🔊 Voice ON` / `🔇 Mute` toggle):
  - **Run Start (`0s`):** Speaks `"Start"` and stays quiet between milestones.
  - **Distance Voice Alerts:**
    - `1 km`, `2 km`, `3 km`, `4 km`: Announces completed minutes and remaining minutes out of 25 (e.g., *"One kilometer complete in 5 minutes. 20 minutes remaining."*).
    - `4.5 km`: Announces *"500 meters remaining. __ minutes left."*
    - `5.0 km`: Announces *"Five kilometers complete in __ minutes."* and **automatically stops** the run.
  - **Scheduled Time Voice Alerts (up to 25 minutes):** Announces completed minutes at `5`, `10`, `15`, `20`, `22`, `23`, `24`, and `25` minutes (`"__ minutes complete"`).
  - **Overtime Mode (After 25 Minutes):** Does not stop at `25:00` if `5.00 km` is not yet reached; silently snapshots the `25:00` exam checkpoint and announces current distance and elapsed minutes every 1 minute (`26`, `27`, `28`... minutes, e.g., *"4.5 kilometers complete, 27 minutes"*) until `5.00 km` is completed and auto-stops.
  - **Run Summary & Splits:** Displays total distance, elapsed time, average pace (`min/km`), average/max speed (`km/h`), per-kilometer split times (`1 km` to `5 km` with cumulative totals), and a `25 Min Exam Checkpoint` banner for overtime runs.

### 2. `Unlimited` Mode (Open Running & Walking)
- **Completely Silent:** Voice Coach is disabled in `Unlimited` mode so normal walkers and joggers get zero voice interruptions.
- **Continuous Tracking:** No 25-minute limit and no 5 km auto-stop; runs continuously until you manually tap `STOP & SAVE`.

---

## Security Hardening

- **Secret Protection**: `.env*` is gitignored (with `!.env.example` allowed); zero hardcoded API keys, JWTs, or `service_role` secrets in `src/` or `public/`.
- **HTTP Security Headers (`next.config.ts`)**: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, and `Strict-Transport-Security`.
- **Open Redirect Protection (`src/app/auth/callback/route.ts`)**: Validates `next` to start with `/` and not `//` or `/\`.
- **XSS & Avatar Sanitization (`src/lib/sanitize.ts`)**: Strips `<` and `>` from names, allows only `https://` or safe raster `data:image/(png|jpeg|jpg|webp);base64,` avatar URLs, and clamps GPS coordinates (`lat` in `[-90, 90]`, `lng` in `[-180, 180]`).
- **Supabase RLS (`supabase/schema.sql`)**: Row Level Security enabled on `public.profiles` (`auth.uid() = id`) and `public.runs` (`auth.uid() = user_id`) for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.

---

## Quick Start

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in your keys:
   ```bash
   cp .env.example .env.local
   ```
   - `NEXT_PUBLIC_MAPBOX_TOKEN`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`

3. **Set up Supabase tables & RLS**:
   Run `supabase/schema.sql` in your Supabase SQL Editor.

4. **Run locally**:
   ```bash
   npm run dev
   ```

5. **Build for production**:
   ```bash
   npm run build
   npm run start
   ```
