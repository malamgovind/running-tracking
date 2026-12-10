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
- **3-Stage Run Controls & Wake Lock**:
  - **Idle**: Centered green `START RUN` button with a 5-second countdown overlay and Screen Wake Lock (`navigator.wakeLock`).
  - **Running**: Centered `STOP` button requiring a 2-tap confirmation within 3 seconds (`TAP AGAIN TO STOP`).
  - **Paused**: Side-by-side green `RESUME` and red `FINISH` buttons to save the run and open the interactive Start-to-Stop Route Preview modal.
- **Live Telemetry**: Duration (green), Distance in `m` / `km` (red), Current Speed, Max Speed, Avg Speed, and Avg Pace (`min/km`).
- **Profile, Avatar Upload & Run History**: View/Edit profile toggle with `256x256` JPEG canvas compression, `localStorage` + Supabase persistence, and date-grouped run history.
- **Installable PWA**: Configured with `public/manifest.json`, `192x192` & `512x512` PNG icons, and `public/sw.js` for standalone Add to Home Screen support.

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
