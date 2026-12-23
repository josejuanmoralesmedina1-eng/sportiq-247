# ⚡ SportIQ 24/7 — Radar Deportivo Pro

Plataforma web en tiempo real que escanea automáticamente **Hoy, Mañana y Pasado Mañana** cada 5 minutos (24/7) en **Tenis (ATP/WTA), Fútbol (19 ligas y copas), NBA, NCAAB, NFL y NHL**.

## ¿Qué analiza automáticamente?
- **Probabilidad real sin margen (vig-free)** combinada con modelo propio de fuerza (récords, localía, rachas y rankings).
- **Clasificación automática por bloques:** `💎 90%+`, `🟢 85%`, `🔵 80%`, `🟡 75%`, `🟠 70%` y `🚫 Trampas (<70%)`.
- **Clima y altitud exactos a la hora del partido (Open-Meteo):** temperatura, humedad, lluvia %, viento, estadio techado vs aire libre y alertas automáticas de altitud extrema (`>1,500 msnm`).
- **Fatiga Back-to-Back (B2B):** detecta automáticamente si un equipo jugó ayer.
- **Lesiones / Bajas reales, Últimos 10 partidos, Rivales Compartidos, Tabla de Mercados y Noticias/Comentarios:** al hacer clic en **🔬 Investigar Todo** en cualquier partido.
- **📜 Historial Aislado de 7 Días (`data/history_7d.json`):** sella cada pronóstico (ganador, goles/puntos/juegos, córners y tarjetas) antes del inicio del partido sin interferir con el radar en vivo, compara lo predicho contra lo que realmente sucedió (`✅` verde / `❌` rojo + cifras reales) y muestra arriba del todo el porcentaje global en verde y rojo.
- **🤖 Generador Automático de Tickets (Límites Draftea):**
  - **🛡️ Seguro Auto:** 5 patas rocas `≥80%` sin NHL ni B2B.
  - **🎛️ Seguro a Medida (N patas):** elige cualquier cantidad de `2` a `25` patas (ej. `12 patas`) ordenadas por mayor seguridad real.
  - **🚀 Soñador Draftea Máx:** construye automáticamente hasta **25 patas** o el tope de **25,000x** empezando siempre por las selecciones más seguras.

## Cómo usarla en tu compu (24/7 local)
Haz doble clic en **`INICIAR_RADAR.bat`** y se abrirá automáticamente en `http://127.0.0.1:3456/`.

## Cómo subirla GRATIS a Internet 24/7 (para abrirla desde tu celular junto a Draftea)
Como la app es 100% web estática (no necesita Node ni Python ni base de datos), puedes arrastrar toda la carpeta `sports-radar-247` a:
- **Netlify Drop** (`https://app.netlify.com/drop`) o **Cloudflare Pages** / **GitHub Pages**.
Te dará un enlace `https://...` activo **24/7 incluso con tu computadora apagada**, que puedes abrir directo desde tu teléfono mientras armas tus tickets en Draftea.
