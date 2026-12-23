# 🚀 Guía Rápida: Activar SportIQ 24/7 Global ($0/mes) + Enlace Nuevo (Cloudflare Pages / Vercel)

Con estos 3 pasos (todos en plan **100% gratuito**) logras:
1. **Historial global sincronizado** entre tu celular, tu laptop y cualquier dispositivo.
2. **Robot 24/7 automático** que escanea, corre 10,000 simulaciones y sella partidos con SHA-256 aunque apagues Chrome y tu compu.
3. **Enlace nuevo sin límite de créditos de Netlify** (en Cloudflare Pages o Vercel).

---

## Paso 1: Crear tu Base de Datos Global Gratis en Supabase (2 minutos)
1. Entra a [supabase.com](https://supabase.com) y crea una cuenta gratis → **New Project** (ej. `sportiq-247`).
2. Ve a **SQL Editor** → **New Query** → pega todo el contenido de `supabase/schema.sql` y dale clic a **Run**.
3. Ve a **Project Settings → API** y copia:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon public key** (para la web en tu cel y lap)
   - **service_role secret key** (solo para el robot privado de GitHub Actions)

> 💡 Para conectar tu cel y tu lap hoy mismo: abre SportIQ → ve a **📜 Historial** → pulsa **☁️ Sincronizar Nube Global (Supabase)** y pega tu `Project URL` y tu `anon public key` (o pégalos una vez en `js/cloud_sync.js` en `DEFAULT_CLOUD_CFG` para que se conecte solo en todos los dispositivos).

---

## Paso 2: Subir el Proyecto a GitHub y Activar el Robot 24/7 (2 minutos)
1. Crea un repositorio privado en [github.com](https://github.com/new) (ej. `sportiq-247`) y sube los archivos del proyecto (incluyendo `.github/workflows/sportiq-247-cron.yml` y `backend_247/cron_scanner.mjs`).
2. En tu repo de GitHub ve a **Settings → Secrets and variables → Actions → New repository secret** y agrega 2 secretos:
   - `SUPABASE_URL` = tu Project URL de Supabase
   - `SUPABASE_SERVICE_ROLE_KEY` = tu service_role key de Supabase
3. Ve a la pestaña **Actions** → selecciona **SportIQ 24/7 Cloud Scanner & SHA-256 Sealer** → clic en **Run workflow**.
4. ¡Listo! A partir de ahí correrá **automáticamente cada 30 minutos 24/7** aunque apagues tu laptop.

---

## Paso 3: Obtener tu Enlace Nuevo Gratis en Cloudflare Pages o Vercel (1 minuto)
- **Opción A — Cloudflare Pages (recomendada, despliegues ilimitados gratis):**
  1. Entra a [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages → Create → Pages → Connect to Git**.
  2. Elige tu repositorio `sportiq-247` (Build command: vacío, Output directory: `/`).
  3. Te dará tu enlace nuevo permanente `https://sportiq-247.pages.dev` (y cada cambio en GitHub se publica solo sin gastar créditos).
- **Opción B — Vercel:**
  1. Entra a [vercel.com/new](https://vercel.com/new) → importa tu repo `sportiq-247` → **Deploy**.
  2. Te dará tu enlace nuevo `https://sportiq-247.vercel.app`.

> 🔒 Recuerda que `private_lab.html` y `data/private_lab_tickets/` son locales y nunca se suben al sitio público si usas `SUBIR_A_NETLIFY_SportIQ` o agregas `private_lab.html` y `data/` a `.gitignore`.
