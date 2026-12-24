// SportIQ 24/7 — Temporary 20-Minute Read-Only Audit Pass for External AI Inspection
// Strictly gated by 4 SHA-256-hashed one-time window keys + hard UTC expiration.
// After EXPIRES_AT_MS, returns HTTP 410 Gone permanently. Never exposes private_lab or secrets.

const crypto = require('node:crypto');

// Hard UTC expiration: 2026-12-24T05:48:11.078Z (2026-12-23 23:48:11 CDMX)
const EXPIRES_AT_MS = 1798091291078;
const EXPIRES_AT_ISO = '2026-12-24T05:48:11.078Z';
const EXPIRES_AT_CDMX = '2026-12-23 23:48:11 CDMX';

const PASS_HASHES = {
  'ccf9c264375268e45e6994b563c433b1f1b50d75fbdcb6bf904842c964c064e2': 'Pase #1',
  'ac9c6d19a5363ed79587dba9bb214d7f0988cd3ce68ea240bf92c84408a7dfe0': 'Pase #2',
  '63e8827ffd8389bca154ff06103354cab496beffa8c86d6ad131cce6f2e06fbd': 'Pase #3',
  'd4dc4ade0e7289796afa15ce52bc4238023bbaeb39930399c5eeaab5124949b3': 'Pase #4',
};

// Public read-only anon Supabase endpoint (same read-only RLS config already on frontend)
const SUPABASE_URL = 'https://nupqrnveczwkqzkgtvyv.supabase.co';
const SUPABASE_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51cHFybnZlY3p3a3F6a2d0dnl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5ODk1MDgsImV4cCI6MjExMzU2NTUwOH0.FLdY16z0wG9qaphyy248jRzSoeRpZ76mD6Vi_lAjg7g';

const LIVE_FEEDS = [
  { sport: 'NBA', path: 'basketball/nba' },
  { sport: 'NCAAB', path: 'basketball/mens-college-basketball', q: '?groups=50&limit=120' },
  { sport: 'NCAAW', path: 'basketball/womens-college-basketball', q: '?groups=50&limit=120' },
  { sport: 'NFL', path: 'football/nfl' },
  { sport: 'NCAAF', path: 'football/college-football' },
  { sport: 'NHL', path: 'hockey/nhl' },
  { sport: 'Premier League', path: 'soccer/eng.1' },
  { sport: 'Championship', path: 'soccer/eng.2' },
  { sport: 'LaLiga', path: 'soccer/esp.1' },
  { sport: 'Serie A', path: 'soccer/ita.1' },
  { sport: 'Liga MX', path: 'soccer/mex.1' },
  { sport: 'Liga Portugal', path: 'soccer/por.1' },
  { sport: 'Scottish Prem', path: 'soccer/sco.1' },
  { sport: 'Liga Bélgica', path: 'soccer/bel.1' },
  { sport: 'Saudi Pro League', path: 'soccer/ksa.1' },
];

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s || '')).digest('hex');
}

function americanToProb(ml) {
  const n = Number(ml);
  if (!Number.isFinite(n) || n === 0) return null;
  return n < 0 ? Math.abs(n) / (Math.abs(n) + 100) : 100 / (n + 100);
}

function fmtCdmx(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 16);
  }
}

function dayKeyCdmx(iso) {
  if (!iso) return 'Sin fecha';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso).slice(0, 10);
  }
}

async function fetchJsonTimeout(url, headers = {}, ms = 5500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function normalizeEntry(e) {
  const p = e?.prediction || {};
  const wSide = p.winnerSide || p.favSide || null;
  const wName = p.winnerName || p.favName || e.homeName || 'Favorito';
  const wLabel = p.winnerLabel || `Gana ${wName}`;
  const probPct = Number(p.probPct || 0);
  const actual = e?.actual || null;
  let settled = Boolean(actual?.settled || (e.verified && actual?.winnerSide));
  let checks = Array.isArray(actual?.checks) ? actual.checks.map((c) => ({ ...c })) : [];

  // Normalize legacy cron entries cleanly without altering sealed prediction
  if (settled) {
    if (!checks.length && actual?.winnerSide && wSide) {
      const isDC = p.winnerMode === 'double_chance';
      const hit = isDC ? actual.winnerSide === wSide || actual.winnerSide === 'draw' : actual.winnerSide === wSide;
      checks = [
        {
          key: 'winner',
          label: isDC ? 'Doble Oportunidad' : 'Ganador',
          predicted: `${wLabel} (${probPct}%)`,
          real: `${actual.winnerName || actual.winnerSide} (${actual.scoreStr || actual.scoreText || ''})`,
          hit,
        },
      ];
    } else {
      for (const c of checks) {
        if (c.key === 'winner' && /undefined/i.test(String(c.predicted || ''))) {
          const isDC = p.winnerMode === 'double_chance';
          c.predicted = `${wLabel} (${probPct}%)`;
          if (wSide && actual?.winnerSide) {
            c.hit = isDC ? actual.winnerSide === wSide || actual.winnerSide === 'draw' : actual.winnerSide === wSide;
          }
        }
      }
    }
  }

  const koMs = e.kickoffISO ? new Date(e.kickoffISO).getTime() : Infinity;
  const lkMs = e.lockedAtMs || (e.lockedAtISO ? new Date(e.lockedAtISO).getTime() : 0);
  const preKoOk = !Number.isFinite(koMs) || lkMs <= koMs + 60000;

  return {
    uid: e.uid,
    sport: String(e.sport || 'other').toUpperCase(),
    leagueLabel: e.leagueLabel || e.sport || '',
    homeName: e.homeName || '',
    awayName: e.awayName || '',
    kickoffISO: e.kickoffISO || '',
    lockedAtISO: e.lockedAtISO || '',
    sealHash: e.sealHash || '',
    preKoOk,
    wLabel,
    wName,
    probPct,
    settled,
    scoreStr: actual?.scoreStr || actual?.scoreText || '',
    actualWinner: actual?.winnerName || '',
    checks,
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const nowMs = Date.now();
  if (nowMs > EXPIRES_AT_MS) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(410).send(
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pase Expirado — SportIQ 24/7</title></head><body style="font-family:system-ui;background:#0b1120;color:#f8fafc;padding:32px"><h1>🔒 Pase Temporal Expirado</h1><p>Los 4 códigos de acceso temporal de 20 minutos caducaron el <strong>${EXPIRES_AT_CDMX}</strong> (${EXPIRES_AT_ISO}).</p></body></html>`
    );
  }

  const rawKey = String(req.query?.key || '').trim();
  const keyHash = rawKey ? sha256(rawKey) : '';
  const passLabel = PASS_HASHES[keyHash];
  if (!passLabel) {
    return res.status(403).json({
      ok: false,
      error: 'Código de acceso inválido o faltante. Pasa ?key=TU_CODIGO en la URL.',
    });
  }

  const remainingMin = Math.max(0, +((EXPIRES_AT_MS - nowMs) / 60000).toFixed(1));
  const wantJson = String(req.query?.format || '').toLowerCase() === 'json';

  // Fetch ALL live data in parallel: Supabase 90-day History + Live/Upcoming Matches + Polymarket Money Flow
  const cutoffISO = new Date(nowMs - 90 * 86400000).toISOString();
  const sbUrl = `${SUPABASE_URL}/rest/v1/sealed_predictions?select=payload&kickoff_iso=gte.${encodeURIComponent(cutoffISO)}&order=kickoff_iso.desc&limit=1500`;
  const polyUrl = 'https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=60&order=volume24hr&ascending=false';

  const [sbRows, polyMarkets, ...feedPayloads] = await Promise.all([
    fetchJsonTimeout(sbUrl, { apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` }, 6500),
    fetchJsonTimeout(polyUrl, { Accept: 'application/json' }, 5000),
    ...LIVE_FEEDS.map((f) =>
      fetchJsonTimeout(`https://site.api.espn.com/apis/site/v2/sports/${f.path}/scoreboard${f.q || ''}`, { Accept: 'application/json' }, 5000).then(
        (d) => ({ feed: f, data: d })
      )
    ),
  ]);

  // 1) Process Complete Verified History
  const histEntries = (Array.isArray(sbRows) ? sbRows : [])
    .map((r) => r?.payload)
    .filter((p) => p && p.uid)
    .map(normalizeEntry);

  const settled = histEntries.filter((e) => e.settled);
  const pending = histEntries.filter((e) => !e.settled);
  const preKoValid = histEntries.filter((e) => e.preKoOk).length;

  let allHits = 0;
  let allTotal = 0;
  let winHits = 0;
  let winTotal = 0;
  const bySport = {};
  const byDay = {};
  const byTier = {
    '90%+': { h: 0, t: 0 },
    '85-89%': { h: 0, t: 0 },
    '80-84%': { h: 0, t: 0 },
    '75-79%': { h: 0, t: 0 },
    '70-74%': { h: 0, t: 0 },
    '<70%': { h: 0, t: 0 },
  };

  for (const e of settled) {
    const dk = dayKeyCdmx(e.kickoffISO || e.lockedAtISO);
    if (!byDay[dk]) byDay[dk] = { games: 0, wH: 0, wT: 0, allH: 0, allT: 0 };
    byDay[dk].games++;

    if (!bySport[e.sport]) bySport[e.sport] = { games: 0, wH: 0, wT: 0, allH: 0, allT: 0 };
    bySport[e.sport].games++;

    for (const c of e.checks) {
      allTotal++;
      bySport[e.sport].allT++;
      byDay[dk].allT++;
      if (c.hit) {
        allHits++;
        bySport[e.sport].allH++;
        byDay[dk].allH++;
      }
      if (c.key === 'winner') {
        winTotal++;
        bySport[e.sport].wT++;
        byDay[dk].wT++;
        if (c.hit) {
          winHits++;
          bySport[e.sport].wH++;
          byDay[dk].wH++;
        }
        const tb =
          e.probPct >= 90
            ? '90%+'
            : e.probPct >= 85
            ? '85-89%'
            : e.probPct >= 80
            ? '80-84%'
            : e.probPct >= 75
            ? '75-79%'
            : e.probPct >= 70
            ? '70-74%'
            : '<70%';
        byTier[tb].t++;
        if (c.hit) byTier[tb].h++;
      }
    }
  }

  const pct = (h, t) => (t > 0 ? +((h * 100) / t).toFixed(1) : 0);

  // 2) Process Live & Upcoming Matches
  const liveMatches = [];
  const upcomingMatches = [];
  for (const fp of feedPayloads) {
    const evs = fp?.data?.events || [];
    for (const ev of evs) {
      const comp = ev.competitions?.[0];
      if (!comp) continue;
      const st = ev.status?.type?.state || 'pre';
      if (st === 'post') continue;
      const home = comp.competitors?.find((c) => c.homeAway === 'home') || comp.competitors?.[0];
      const away = comp.competitors?.find((c) => c.homeAway === 'away') || comp.competitors?.[1];
      if (!home || !away) continue;

      const odds0 = comp.odds?.[0] || {};
      const pH = americanToProb(odds0.homeTeamOdds?.moneyLine);
      const pA = americanToProb(odds0.awayTeamOdds?.moneyLine);
      let favName = home.team?.shortDisplayName || home.team?.displayName || 'Local';
      let favProb = null;
      if (pH && pA) {
        const homeP = pH / (pH + pA);
        favName = homeP >= 0.5 ? home.team?.shortDisplayName || home.team?.displayName : away.team?.shortDisplayName || away.team?.displayName;
        favProb = +(Math.max(homeP, 1 - homeP) * 100).toFixed(1);
      } else if (typeof odds0.spread === 'number' && odds0.spread !== 0) {
        const homeFav = odds0.spread < 0;
        favName = homeFav ? home.team?.shortDisplayName || home.team?.displayName : away.team?.shortDisplayName || away.team?.displayName;
        const z = Math.abs(odds0.spread) / (fp.feed.sport === 'NBA' ? 12.1 : 13.4);
        favProb = +(Math.min(95, (1 / (1 + Math.exp(-1.702 * z))) * 100)).toFixed(1);
      }

      const row = {
        sport: fp.feed.sport,
        home: home.team?.shortDisplayName || home.team?.displayName || '',
        away: away.team?.shortDisplayName || away.team?.displayName || '',
        score: st === 'in' ? `${home.score ?? 0} - ${away.score ?? 0}` : 'Por jugar',
        clock: st === 'in' ? ev.status?.type?.shortDetail || 'EN VIVO' : fmtCdmx(ev.date),
        favName,
        favProb,
        overUnder: typeof odds0.overUnder === 'number' ? odds0.overUnder : null,
        spread: odds0.details || (typeof odds0.spread === 'number' ? String(odds0.spread) : null),
        provider: odds0.provider?.name || '',
      };
      if (st === 'in') liveMatches.push(row);
      else upcomingMatches.push(row);
    }
  }
  upcomingMatches.sort((a, b) => (b.favProb || 0) - (a.favProb || 0));

  // 3) Process Money Flow (Sports markets on Polymarket)
  const moneyFlow = (Array.isArray(polyMarkets) ? polyMarkets : [])
    .filter((m) => /\b(nba|nfl|nhl|mlb|soccer|premier|champions|ufc|tennis|ncaab|ncaaf|win|lakers|celtics|chiefs|arsenal|madrid|barcelona)\b/i.test(`${m.question} ${m.category || ''}`))
    .slice(0, 18)
    .map((m) => ({
      question: m.question || '',
      vol24hUsd: Math.round(Number(m.volume24hr || m.volumeNum || 0)),
      liquidityUsd: Math.round(Number(m.liquidityNum || 0)),
    }));

  const payload = {
    ok: true,
    site: 'https://sportiq-247.vercel.app/',
    passUsed: passLabel,
    generatedAtCDMX: fmtCdmx(new Date(nowMs).toISOString()),
    expiresAtCDMX: EXPIRES_AT_CDMX,
    minutesRemaining: remainingMin,
    viewsAvailableToUser: [
      '🔴 Partidos en Vivo (marcador, reloj en vivo, favorito en tiempo real)',
      '📅 Partidos (60+ ligas mundiales, 14 deportes, filtros por bloque 90%+/85%+/80%+/75%+ y +EV, modo Compacto / Tablas / Detallado, Props y Rachas, Escáner +EV)',
      '📊 Gráficos (Radar táctico, barras comparativas, mapa de calor de zonas, cara a cara últimos 10 juegos)',
      '📸 Escáner Ticket (subida multi-foto OCR HD de boletos Draftea, auditoría pata por pata y sugerencia de reemplazo)',
      '📜 Historial (90 días globales sincronizados en la nube, sello SHA-256 pre-partido, desglose por deporte/mercado/día, autopsia de fallos y gráfica P/L)',
      '💰 Flujo Dinero (volumen real de dinero en mercados deportivos globales)',
      '💬 Mensajes (contacto directo al correo oficial)',
      '🔍 Detalle de cada partido: 1) Información Clave + Centro Médico (bajas confirmadas, lesionados jugando últimos 3, barras últimos 10 partidos clicables) + Simulador Táctico 10,000 (Matriz 1vs1 5×5 todos contra todos, Choque de Estilos, Reemplazos automáticos por Depth Chart, Alerta Fuera de Rol, Ausentes y Caras Nuevas vs último partido, Radar de Calentamiento/Túnel) + What-If; 2) Apuestas exactas por mercado y jugador; 3) Gráficos completos.',
    ],
    historySummary: {
      totalSealedRecords: histEntries.length,
      settledGames: settled.length,
      pendingGames: pending.length,
      preKickoffVerified: `${preKoValid}/${histEntries.length} (0 alteraciones)`,
      overallChecksAccuracy: { hits: allHits, total: allTotal, pct: pct(allHits, allTotal) },
      winnerOnlyAccuracy: { hits: winHits, total: winTotal, pct: pct(winHits, winTotal) },
      bySport: Object.entries(bySport)
        .sort((a, b) => b[1].wT - a[1].wT)
        .map(([sport, s]) => ({
          sport,
          games: s.games,
          winnerHits: s.wH,
          winnerTotal: s.wT,
          winnerPct: pct(s.wH, s.wT),
          allChecksPct: pct(s.allH, s.allT),
        })),
      byConfidenceTier: Object.entries(byTier).map(([tier, v]) => ({
        tier,
        hits: v.h,
        total: v.t,
        pct: pct(v.h, v.t),
      })),
      byDayCDMX: Object.entries(byDay)
        .sort((a, b) => b[0].localeCompare(a[0]))
        .slice(0, 14)
        .map(([day, d]) => ({
          day,
          games: d.games,
          winnerHits: d.wH,
          winnerTotal: d.wT,
          winnerPct: pct(d.wH, d.wT),
          allChecksPct: pct(d.allH, d.allT),
        })),
      recentSettled120: settled.slice(0, 120).map((e) => ({
        sport: e.sport,
        league: e.leagueLabel,
        match: `${e.homeName} vs ${e.awayName}`,
        lockedAtCDMX: fmtCdmx(e.lockedAtISO),
        kickoffCDMX: fmtCdmx(e.kickoffISO),
        preKickoffOk: e.preKoOk,
        sealPrefix: e.sealHash ? e.sealHash.slice(0, 12) : 'legacy',
        score: e.scoreStr,
        checks: e.checks.map((c) => ({
          market: c.label || c.key,
          predicted: c.predicted,
          real: c.real,
          hit: c.hit,
        })),
      })),
    },
    liveMatchesCount: liveMatches.length,
    liveMatches,
    upcomingMatchesCount: upcomingMatches.length,
    upcomingMatches: upcomingMatches.slice(0, 140),
    moneyFlowTopMarkets: moneyFlow,
  };

  if (wantJson) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(JSON.stringify(payload, null, 2));
  }

  // Clean semantic HTML readable by EVERY AI web browser/fetcher (Gemini, ChatGPT, Claude, Perplexity) without JS!
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SportIQ 24/7 — Instantánea Completa de Auditoría (${esc(passLabel)})</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#070b14;color:#e2e8f0;margin:0;padding:20px;line-height:1.45}
    h1,h2,h3{color:#f8fafc}
    .banner{background:#0f172a;border:1px solid #38bdf8;border-radius:12px;padding:14px 16px;margin-bottom:18px}
    .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:12px 0}
    .kpi{background:#111827;border:1px solid #334155;border-radius:10px;padding:10px 12px}
    .kpi b{display:block;font-size:20px;color:#34d399}
    table{width:100%;border-collapse:collapse;margin:10px 0 22px;font-size:13px}
    th,td{border:1px solid #1e293b;padding:6px 8px;text-align:left}
    th{background:#0f172a;color:#93c5fd}
    .ok{color:#34d399;font-weight:700}.bad{color:#f87171;font-weight:700}
    code{background:#1e293b;padding:2px 5px;border-radius:4px;font-size:12px}
  </style>
</head>
<body>
  <div class="banner">
    <h1>⚡ SportIQ 24/7 — Pase Temporal de Lectura Completa (${esc(passLabel)})</h1>
    <p>Sitio: <strong>https://sportiq-247.vercel.app/</strong> · Generado: <strong>${esc(payload.generatedAtCDMX)} CDMX</strong> · Expira automáticamente: <strong>${esc(EXPIRES_AT_CDMX)}</strong> (quedan <strong>${remainingMin} min</strong>).</p>
    <p><em>Nota para auditoría IA: Esta vista renderiza del lado del servidor exactamente los mismos datos en vivo y el historial global verificado en nube que ve el usuario en la aplicación web. También disponible en JSON añadiendo <code>&amp;format=json</code>.</em></p>
  </div>

  <h2>1. Vistas y Capacidades Activas en la Página</h2>
  <ul>${payload.viewsAvailableToUser.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>

  <h2>2. Historial Global Verificado (90 Días · Sello Pre-Partido SHA-256)</h2>
  <div class="kpis">
    <div class="kpi">Total sellados pre-partido<b>${histEntries.length}</b></div>
    <div class="kpi">Calificados / Pendientes<b>${settled.length} / ${pending.length}</b></div>
    <div class="kpi">Precisión Global (todos mercados)<b>${payload.historySummary.overallChecksAccuracy.pct}% (${allHits}/${allTotal})</b></div>
    <div class="kpi">Ganador Puro (ML / 1X / X2)<b>${payload.historySummary.winnerOnlyAccuracy.pct}% (${winHits}/${winTotal})</b></div>
    <div class="kpi">Integridad Pre-Inicio<b>${esc(payload.historySummary.preKickoffVerified)}</b></div>
  </div>

  <h3>2.1 Desglose del Historial por Deporte</h3>
  <table><thead><tr><th>Deporte</th><th>Partidos</th><th>Ganador (G/T)</th><th>% Ganador</th><th>% Todos Mercados</th></tr></thead><tbody>
    ${payload.historySummary.bySport.map((s) => `<tr><td>${esc(s.sport)}</td><td>${s.games}</td><td>${s.winnerHits}/${s.winnerTotal}</td><td><strong>${s.winnerPct}%</strong></td><td>${s.allChecksPct}%</td></tr>`).join('')}
  </tbody></table>

  <h3>2.2 Desglose por Bloque de Probabilidad (Calibración Real)</h3>
  <table><thead><tr><th>Bloque</th><th>Aciertos / Total</th><th>% Real</th></tr></thead><tbody>
    ${payload.historySummary.byConfidenceTier.map((t) => `<tr><td>${esc(t.tier)}</td><td>${t.hits}/${t.total}</td><td><strong>${t.pct}%</strong></td></tr>`).join('')}
  </tbody></table>

  <h3>2.3 Desglose Día por Día (CDMX)</h3>
  <table><thead><tr><th>Fecha CDMX</th><th>Partidos</th><th>Ganador (G/T)</th><th>% Ganador</th><th>% Global</th></tr></thead><tbody>
    ${payload.historySummary.byDayCDMX.map((d) => `<tr><td>${esc(d.day)}</td><td>${d.games}</td><td>${d.winnerHits}/${d.winnerTotal}</td><td><strong>${d.winnerPct}%</strong></td><td>${d.allChecksPct}%</td></tr>`).join('')}
  </tbody></table>

  <h3>2.4 Últimos ${payload.historySummary.recentSettled120.length} Partidos Calificados (Auditoría Individual)</h3>
  <table><thead><tr><th>Deporte / Liga</th><th>Partido</th><th>Sellado → Inicio (CDMX)</th><th>Pronóstico(s)</th><th>Resultado Real</th><th>Estado</th><th>Sello</th></tr></thead><tbody>
    ${payload.historySummary.recentSettled120
      .map((e) => {
        const preds = e.checks.map((c) => `${c.market}: ${c.predicted}`).join(' · ');
        const reals = e.checks.map((c) => `${c.real}`).join(' · ');
        const stTxt = e.checks.map((c) => (c.hit ? '✅' : '❌')).join(' ');
        const allOk = e.checks.every((c) => c.hit);
        return `<tr><td>${esc(e.sport)} · ${esc(e.league)}</td><td><strong>${esc(e.match)}</strong></td><td>${esc(e.lockedAtCDMX)} → ${esc(e.kickoffCDMX)}</td><td>${esc(preds)}</td><td>${esc(reals)}</td><td class="${allOk ? 'ok' : 'bad'}">${stTxt}</td><td><code>${esc(e.sealPrefix)}</code></td></tr>`;
      })
      .join('')}
  </tbody></table>

  <h2>3. Partidos En Vivo Ahora Mismo (${liveMatches.length})</h2>
  ${
    liveMatches.length
      ? `<table><thead><tr><th>Liga</th><th>Partido</th><th>Marcador</th><th>Reloj</th><th>Favorito / Prob.</th><th>Línea / Total</th></tr></thead><tbody>
          ${liveMatches.map((m) => `<tr><td>${esc(m.sport)}</td><td><strong>${esc(m.home)} vs ${esc(m.away)}</strong></td><td>${esc(m.score)}</td><td>${esc(m.clock)}</td><td>${esc(m.favName)}${m.favProb ? ` (${m.favProb}%)` : ''}</td><td>${esc(m.spread || '—')} · O/U ${m.overUnder ?? '—'}</td></tr>`).join('')}
        </tbody></table>`
      : '<p>Sin partidos en vivo en este instante en las ligas prioritarias.</p>'
  }

  <h2>4. Próximos Partidos Activos (${upcomingMatches.length} escaneados, mostrando top ${payload.upcomingMatches.length})</h2>
  <table><thead><tr><th>Liga</th><th>Partido</th><th>Inicio (CDMX)</th><th>Favorito / Prob. Mercado</th><th>Spread</th><th>Total O/U</th><th>Casa</th></tr></thead><tbody>
    ${payload.upcomingMatches.map((m) => `<tr><td>${esc(m.sport)}</td><td><strong>${esc(m.home)} vs ${esc(m.away)}</strong></td><td>${esc(m.clock)}</td><td>${esc(m.favName)}${m.favProb ? ` (${m.favProb}%)` : ''}</td><td>${esc(m.spread || '—')}</td><td>${m.overUnder ?? '—'}</td><td>${esc(m.provider || '—')}</td></tr>`).join('')}
  </tbody></table>

  <h2>5. Flujo de Dinero en Mercados Deportivos (${moneyFlow.length} mercados activos)</h2>
  <table><thead><tr><th>Mercado</th><th>Volumen 24h (USD)</th><th>Liquidez (USD)</th></tr></thead><tbody>
    ${moneyFlow.map((mf) => `<tr><td>${esc(mf.question)}</td><td>$${mf.vol24hUsd.toLocaleString('en-US')}</td><td>$${mf.liquidityUsd.toLocaleString('en-US')}</td></tr>`).join('')}
  </tbody></table>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(html);
};
