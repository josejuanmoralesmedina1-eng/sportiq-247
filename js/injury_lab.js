// SportIQ 24/7 v25 — Centro Médico de Bajas, Lesionados Jugando (Últimos 3)
// y Gráfica Interactiva de Barras de Últimos 10 Partidos (Jugadores + Equipos)

import { APP_CONFIG } from './config.js';

const ESPN_WEB_COMMON = 'https://site.web.api.espn.com/apis/common/v3/sports';
const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const fullGamelogCache = new Map();
const teamBoxscoreCache = new Map();
const CACHE_TTL = 20 * 60 * 1000;

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fetchJsonSmart(url, timeoutMs = 9000) {
  const tryFetch = async (u) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(u, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  };
  const isVercelHttps =
    location.protocol === 'https:' &&
    !isLocalServer() &&
    !location.hostname.endsWith('netlify.app');
  if (isVercelHttps && /^https:\/\/site(\.web)?\.api\.espn\.com\//.test(url)) {
    const d = await tryFetch(`/api/espn?soft=1&url=${encodeURIComponent(url)}`);
    if (d && d.ok === false && d.upstreamStatus) throw new Error('fetch_failed');
    return d;
  }
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    throw new Error('fetch_failed');
  }
}

// =========================================================================
// 1. TRANSLATION & CLASSIFICATION OF REAL INJURY STATUSES & BODY PARTS
// =========================================================================
const BODY_PART_ES = {
  achilles: 'Tendón de Aquiles',
  ankle: 'Tobillo',
  arm: 'Brazo',
  back: 'Espalda',
  calf: 'Pantorrilla',
  chest: 'Pecho',
  collarbone: 'Clavícula',
  concussion: 'Conmoción',
  elbow: 'Codo',
  eye: 'Ojo',
  finger: 'Dedo',
  foot: 'Pie',
  forearm: 'Antebrazo',
  groin: 'Ingle',
  hamstring: 'Isquiotibial',
  hand: 'Mano',
  head: 'Cabeza',
  heel: 'Talón',
  hip: 'Cadera',
  illness: 'Enfermedad',
  knee: 'Rodilla',
  leg: 'Pierna',
  lower: 'Zona baja',
  neck: 'Cuello',
  nose: 'Nariz',
  pectoral: 'Pectoral',
  pelvis: 'Pelvis',
  personal: 'Motivo personal',
  quadriceps: 'Cuádriceps',
  quad: 'Cuádriceps',
  rest: 'Descanso',
  rib: 'Costilla',
  ribs: 'Costillas',
  shin: 'Espinilla',
  shoulder: 'Hombro',
  soreness: 'Dolor / Molestia',
  sprain: 'Esguince',
  strain: 'Distensión',
  surgery: 'Cirugía',
  tendinitis: 'Tendinitis',
  thigh: 'Muslo',
  thumb: 'Pulgar',
  toe: 'Dedo del pie',
  upper: 'Zona superior',
  wrist: 'Muñeca',
  left: 'Izq.',
  right: 'Der.',
};

export function translateInjuryPart(text) {
  if (!text) return '';
  let out = String(text).trim();
  for (const [en, es] of Object.entries(BODY_PART_ES)) {
    out = out.replace(new RegExp(`\\b${en}\\b`, 'gi'), es);
  }
  return out;
}

export function classifyInjuryStatus(status = '') {
  const s = String(status || '').trim();
  if (/out|injured reserve|\bir\b|pup|suspend|inactiv|season/i.test(s)) {
    return {
      tier: 'out',
      badge: '🚫 BAJA CONFIRMADA',
      shortBadge: 'BAJA (OUT)',
      cls: 'med-out',
      priority: 3,
    };
  }
  if (/doubtful/i.test(s)) {
    return {
      tier: 'doubtful',
      badge: '🟠 MUY EN DUDA (DOUBTFUL)',
      shortBadge: 'MUY EN DUDA',
      cls: 'med-doubt',
      priority: 2,
    };
  }
  if (/day-to-day|questionable|probable|gtd|active|limited|molestia/i.test(s)) {
    const isProb = /probable|active/i.test(s);
    return {
      tier: 'playing_injured',
      badge: isProb ? '🩹 LESIONADO — JUEGA / PROBABLE' : '🩹 LESIONADO — EN DUDA / DTD',
      shortBadge: isProb ? 'JUEGA C/ MOLESTIA' : 'DTD / EN DUDA',
      cls: 'med-dtd',
      priority: 2,
    };
  }
  return {
    tier: 'active',
    badge: '🟢 ACTIVO / DISPONIBLE',
    shortBadge: 'ACTIVO',
    cls: 'med-ok',
    priority: 1,
  };
}

export function extractEspnAthleteId(ath = {}) {
  if (ath?.id && /^\d+$/.test(String(ath.id))) return String(ath.id);
  const uidMatch = String(ath?.uid || '').match(/~a:(\d+)/);
  if (uidMatch) return uidMatch[1];
  for (const lk of ath?.links || []) {
    const m = String(lk?.href || '').match(/\/id\/(\d+)\b/);
    if (m) return m[1];
  }
  return '';
}

function fallbackHeadshot(sport, athleteId) {
  if (!athleteId) return '';
  const map = {
    nba: 'nba',
    ncaab: 'mens-college-basketball',
    ncaaw: 'womens-college-basketball',
    nfl: 'nfl',
    ncaaf: 'college-football',
    nhl: 'nhl',
    mlb: 'mlb',
  };
  const seg = map[sport];
  return seg ? `https://a.espncdn.com/i/headshots/${seg}/players/full/${athleteId}.png` : '';
}

function formatDateFullEs(iso) {
  if (!iso) return { full: 'Fecha N/D', short: '—', day: '' };
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return { full: 'Fecha N/D', short: '—', day: '' };
    const full = new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
    const short = new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      day: 'numeric',
      month: 'short',
    }).format(d);
    const day = new Intl.DateTimeFormat('es-MX', {
      timeZone: APP_CONFIG.timezone,
      weekday: 'short',
    }).format(d);
    return {
      full: full.charAt(0).toUpperCase() + full.slice(1),
      short,
      day: day.charAt(0).toUpperCase() + day.slice(1),
    };
  } catch {
    return { full: String(iso).slice(0, 10), short: String(iso).slice(5, 10), day: '' };
  }
}

// =========================================================================
// 2. SPANISH LABELS FOR EVERY OFFICIAL ESPN GAMELOG COLUMN
// =========================================================================
const STAT_LABEL_ES = {
  MIN: 'Minutos',
  PTS: 'Puntos',
  REB: 'Rebotes',
  AST: 'Asistencias',
  BLK: 'Bloqueos',
  STL: 'Robos',
  '3PT': 'Triples (Met-Int)',
  '3P%': '% Triples',
  FG: 'Tiros Campo (Met-Int)',
  'FG%': '% Tiros Campo',
  FT: 'Tiros Libres (Met-Int)',
  'FT%': '% Tiros Libres',
  TO: 'Pérdidas',
  PF: 'Faltas',
  '+/-': 'Más/Menos (+/-)',
  // NFL
  CMP: 'Pases Completos',
  ATT: 'Intentos',
  YDS: 'Yardas',
  'CMP%': '% Completos',
  AVG: 'Promedio',
  TD: 'Touchdowns (TD)',
  INT: 'Intercepciones',
  LNG: 'Jugada Más Larga',
  SACK: 'Capturas (Sacks)',
  RTG: 'Rating Pasador',
  QBR: 'QBR',
  CAR: 'Acarreos (Rushing)',
  REC: 'Recepciones',
  TGTS: 'Targets',
  FUM: 'Balones Sueltos',
  LST: 'Fumbles Perdidos',
  SOLO: 'Tackleos Solo',
  TOT: 'Tackleos Tot.',
  // Soccer
  G: 'Goles',
  A: 'Asistencias',
  SHOT: 'Tiros Totales',
  SH: 'Tiros Totales',
  SOG: 'Tiros al Arco',
  ST: 'Tiros al Arco',
  FC: 'Faltas Cometidas',
  FA: 'Faltas Recibidas',
  OFF: 'Fueras de Lugar',
  YC: 'Tarjetas Amarillas',
  RC: 'Tarjetas Rojas',
  SV: 'Atajadas',
  GA: 'Goles Recibidos',
  // NHL
  S: 'Tiros a Puerta (SOG)',
  SPCT: '% Tiro',
  PIM: 'Min. Penalización',
  PPG: 'Goles Power Play',
  PPA: 'Asist. Power Play',
  SHG: 'Goles Shorthanded',
  SHA: 'Asist. Shorthanded',
  GWG: 'Gol Ganador',
  'TOI/G': 'Tiempo en Hielo',
  TOI: 'Tiempo en Hielo',
  HIT: 'Golpes (Hits)',
  // MLB
  AB: 'Turnos al Bat',
  R: 'Carreras',
  H: 'Hits',
  '2B': 'Dobles',
  '3B': 'Triples',
  HR: 'Jonrones (HR)',
  RBI: 'Impulsadas (RBI)',
  BB: 'Bases x Bola',
  SO: 'Ponches',
  SB: 'Bases Robadas',
  BA: 'Prom. Bateo',
  OBP: 'OBP',
  SLG: 'SLG',
  OPS: 'OPS',
  IP: 'Entradas Lanz.',
  ER: 'Carreras Limpias',
  K: 'Ponches (K)',
};

function nameToSpanish(name, fallbackLabel) {
  const n = String(name || '').toLowerCase();
  if (n === 'passingyards') return 'Yds de Pase';
  if (n === 'passingtouchdowns') return 'TDs de Pase';
  if (n === 'passingattempts') return 'Intentos Pase';
  if (n === 'completions') return 'Pases Completos';
  if (n === 'rushingyards') return 'Yds Carrera (Rush)';
  if (n === 'rushingattempts') return 'Acarreos (Rush)';
  if (n === 'rushingtouchdowns') return 'TDs Carrera';
  if (n === 'receivingyards') return 'Yds Recepción';
  if (n === 'receptions') return 'Recepciones';
  if (n === 'receivingtargets') return 'Targets';
  if (n === 'receivingtouchdowns') return 'TDs Recepción';
  if (n === 'totalgoals' || n === 'goals') return 'Goles';
  if (n === 'goalassists' || n === 'assists') return 'Asistencias';
  if (n === 'totalshots' || n === 'shotstotal') return 'Tiros Totales';
  if (n === 'shotsontarget') return 'Tiros al Arco';
  if (n === 'yellowcards') return 'Tarjetas Amarillas';
  if (n === 'redcards') return 'Tarjetas Rojas';
  if (n === 'foulscommitted') return 'Faltas Cometidas';
  if (n === 'foulssuffered') return 'Faltas Recibidas';
  if (n === 'saves') return 'Atajadas';
  if (n === 'totalrebounds') return 'Rebotes';
  if (n === 'blocks') return 'Bloqueos';
  if (n === 'steals') return 'Robos';
  if (n === 'points') return 'Puntos';
  if (n === 'turnovers') return 'Pérdidas';
  if (n === 'minutes') return 'Minutos';
  if (n === 'timeonicepergame' || n === 'timeonice') return 'Min. Hielo';
  return STAT_LABEL_ES[String(fallbackLabel || '').toUpperCase()] || fallbackLabel || name;
}

function parseNumericCell(raw, name = '') {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (s === '--' || s === '-' || s === 'N/A') return null;
  // Time format "18:45" -> minutes float
  if (/^\d+:\d{2}$/.test(s)) {
    const [m, sec] = s.split(':').map(Number);
    return +(m + sec / 60).toFixed(1);
  }
  // Made-Attempted like "4-9" or "22/31" -> take first number (made/completed)
  if (/^\d+\s*[-/]\s*\d+$/.test(s)) {
    return parseFloat(s.split(/[-/]/)[0]);
  }
  const n = parseFloat(s.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseAttemptedCell(raw) {
  const s = String(raw ?? '').trim();
  if (/^\d+\s*[-/]\s*\d+$/.test(s)) {
    const parts = s.split(/[-/]/);
    return parseFloat(parts[1]);
  }
  return null;
}

// =========================================================================
// 3. BUILD SELECTABLE CHART METRICS BY SPORT + FULL 10-GAME LOG PARSER
// =========================================================================
function buildMetricDefs(sport, names, labels) {
  const defs = [];
  const findIdx = (candNames = [], candLabels = []) => {
    for (const nm of candNames) {
      const i = names.findIndex((x) => x === nm);
      if (i >= 0) return i;
    }
    for (const lb of candLabels) {
      const i = labels.findIndex((x) => x === lb);
      if (i >= 0) return i;
    }
    return -1;
  };
  const add = (key, label, candNames, candLabels, isAttempted = false) => {
    const idx = findIdx(candNames, candLabels);
    if (idx >= 0) defs.push({ key, label, idx, isAttempted });
  };

  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw' || sport === 'euroleague') {
    add('pts', 'Puntos', ['points'], ['PTS']);
    add('reb', 'Rebotes', ['totalrebounds', 'rebounds'], ['REB']);
    add('ast', 'Asistencias', ['assists'], ['AST']);
    add('3pm', 'Triples (3PM)', ['threepointfieldgoalsmade-threepointfieldgoalsattempted', 'threepointfieldgoalsmade'], ['3PT', '3PM']);
    add('fgm', 'Tiros Encestados', ['fieldgoalsmade-fieldgoalsattempted', 'fieldgoalsmade'], ['FG']);
    add('fga', 'Tiros Intentados', ['fieldgoalsmade-fieldgoalsattempted'], ['FG'], true);
    add('blk', 'Bloqueos', ['blocks'], ['BLK']);
    add('stl', 'Robos', ['steals'], ['STL']);
    add('min', 'Minutos', ['minutes'], ['MIN']);
    add('to', 'Pérdidas', ['turnovers'], ['TO']);
    add('pf', 'Faltas', ['fouls'], ['PF']);
  } else if (sport === 'nfl' || sport === 'ncaaf') {
    add('pass_yds', 'Yds Pase', ['passingyards'], []);
    add('pass_td', 'TDs Pase', ['passingtouchdowns'], []);
    add('pass_cmp', 'Pases Comp.', ['completions'], ['CMP']);
    add('rush_yds', 'Yds Carrera', ['rushingyards'], []);
    add('rush_att', 'Acarreos', ['rushingattempts'], ['CAR']);
    add('rush_td', 'TDs Carrera', ['rushingtouchdowns'], []);
    add('rec_yds', 'Yds Recepción', ['receivingyards'], []);
    add('rec', 'Recepciones', ['receptions'], ['REC']);
    add('rec_td', 'TDs Recepción', ['receivingtouchdowns'], []);
    add('int', 'Intercepciones', ['interceptions'], ['INT']);
    add('sack', 'Sacks', ['sacks'], ['SACK']);
  } else if (sport === 'soccer') {
    add('goals', 'Goles', ['totalgoals', 'goals'], ['G']);
    add('ast', 'Asistencias', ['goalassists', 'assists'], ['A']);
    add('shots', 'Tiros Totales', ['totalshots', 'shots'], ['SHOT', 'SH']);
    add('sog', 'Tiros al Arco', ['shotsontarget'], ['SOG', 'ST']);
    add('saves', 'Atajadas', ['saves'], ['SV']);
    add('fc', 'Faltas Com.', ['foulscommitted'], ['FC']);
    add('fa', 'Faltas Rec.', ['foulssuffered'], ['FA']);
    add('yc', 'Tarjetas Ama.', ['yellowcards'], ['YC']);
    add('rc', 'Tarjetas Roj.', ['redcards'], ['RC']);
  } else if (sport === 'nhl') {
    add('pts', 'Puntos (G+A)', ['points'], ['PTS']);
    add('goals', 'Goles', ['goals'], ['G']);
    add('ast', 'Asistencias', ['assists'], ['A']);
    add('sog', 'Tiros (SOG)', ['shotstotal', 'shots'], ['S', 'SOG']);
    add('pim', 'Penalización', ['penaltyminutes'], ['PIM']);
    add('toi', 'Min. Hielo', ['timeonicepergame', 'timeonice'], ['TOI/G', 'TOI']);
  } else if (sport === 'mlb') {
    add('h', 'Hits', ['hits'], ['H']);
    add('r', 'Carreras', ['runs'], ['R']);
    add('hr', 'Jonrones', ['homeruns'], ['HR']);
    add('rbi', 'RBI', ['rbis'], ['RBI']);
    add('bb', 'Bases x Bola', ['walks'], ['BB']);
    add('so', 'Ponches', ['strikeouts'], ['SO', 'K']);
  }

  // Fallback: map first 8 numeric columns dynamically if sport had unexpected column names
  if (!defs.length) {
    labels.slice(0, 8).forEach((lb, idx) => {
      defs.push({ key: `col_${idx}`, label: nameToSpanish(names[idx], lb), idx, isAttempted: false });
    });
  }
  return defs;
}

export async function fetchFullPlayerLast10(leaguePath, sport, athleteId, injuryInfo = null) {
  if (!athleteId) return null;
  const path = sport === 'soccer' ? 'soccer/all' : leaguePath;
  if (!path) return null;

  const key = `${path}:${athleteId}:${injuryInfo?.dateISO || ''}:${injuryInfo?.status || ''}`;
  const cached = fullGamelogCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;

  try {
    const url = `${ESPN_WEB_COMMON}/${path}/athletes/${athleteId}/gamelog`;
    const data = await fetchJsonSmart(url);
    const names = (data.names || []).map((x) => String(x).toLowerCase());
    const labels = (data.labels || []).map((x) => String(x).toUpperCase());
    const eventsMeta = data.events || {};

    const rawRows = [];
    for (const st of data.seasonTypes || []) {
      for (const cat of st.categories || []) {
        for (const ev of cat.events || []) {
          if (Array.isArray(ev.stats) && ev.stats.length) {
            rawRows.push({ eventId: String(ev.eventId || ''), stats: ev.stats });
          }
        }
      }
    }

    // Sort newest first by gameDate if available, keep top 10
    const enriched = rawRows.map((r) => {
      const meta = eventsMeta[r.eventId] || {};
      const dateISO = meta.gameDate || '';
      const ts = dateISO ? new Date(dateISO).getTime() : 0;
      const dFmt = formatDateFullEs(dateISO);
      const atVs = String(meta.atVs || '').trim() || 'vs';
      const oppName = meta.opponent?.displayName || meta.opponent?.abbreviation || 'Rival';
      const oppAbbr = meta.opponent?.abbreviation || oppName.slice(0, 4).toUpperCase();
      const oppLogo = meta.opponent?.logo || '';
      const score = meta.score || '';
      const resRaw = String(meta.gameResult || '').toUpperCase();
      const resultEs = resRaw === 'W' ? 'G' : resRaw === 'L' ? 'P' : resRaw === 'D' || resRaw === 'T' ? 'E' : '';

      const allStats = r.stats.map((val, idx) => ({
        label: labels[idx] || `Stat ${idx + 1}`,
        labelEs: nameToSpanish(names[idx], labels[idx]),
        name: names[idx] || '',
        raw: String(val ?? '—'),
        num: parseNumericCell(val, names[idx]),
      }));

      return {
        eventId: r.eventId,
        dateISO,
        ts,
        dateFullEs: dFmt.full,
        dateShortEs: dFmt.short,
        dayShortEs: dFmt.day,
        atVs,
        oppName,
        oppAbbr,
        oppLogo,
        score,
        resultEs,
        leagueAbbr: meta.leagueAbbreviation || '',
        rawStats: r.stats,
        allStats,
        metrics: {},
        flags: [],
      };
    });

    if (enriched.some((x) => x.ts > 0)) {
      enriched.sort((a, b) => b.ts - a.ts);
    }

    const last10NewestFirst = enriched.slice(0, 10);
    if (!last10NewestFirst.length) return null;

    const metricDefs = buildMetricDefs(sport, names, labels);

    // Populate numeric metrics per game + NBA PRA combo
    for (const g of last10NewestFirst) {
      for (const md of metricDefs) {
        const rawCell = g.rawStats[md.idx];
        const v = md.isAttempted ? parseAttemptedCell(rawCell) : parseNumericCell(rawCell, names[md.idx]);
        g.metrics[md.key] = v ?? 0;
      }
      if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
        g.metrics.pra = +((g.metrics.pts || 0) + (g.metrics.reb || 0) + (g.metrics.ast || 0)).toFixed(1);
      }
      if (sport === 'nfl' || sport === 'ncaaf') {
        g.metrics.total_td = +((g.metrics.pass_td || 0) + (g.metrics.rush_td || 0) + (g.metrics.rec_td || 0)).toFixed(1);
      }
    }

    // Add derived combo metrics to selectable list when applicable
    if ((sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') && metricDefs.some((d) => d.key === 'pts')) {
      metricDefs.splice(3, 0, { key: 'pra', label: 'P+R+A (Combo)', idx: -1 });
    }
    if ((sport === 'nfl' || sport === 'ncaaf') && metricDefs.some((d) => d.key.endsWith('_td'))) {
      metricDefs.push({ key: 'total_td', label: 'TDs Totales', idx: -1 });
    }

    // Keep only metrics that actually have non-zero activity across the 10 games (except core primary stat)
    const activeMetrics = metricDefs.filter((md, idx) => {
      if (idx === 0) return true;
      return last10NewestFirst.some((g) => (g.metrics[md.key] || 0) > 0);
    });

    // =========================================================================
    // MEDICAL & PHYSICAL ANOMALY DETECTION PER GAME + PLAYING-INJURED LAST 3
    // =========================================================================
    const minsArr = last10NewestFirst.map((g) => g.metrics.min ?? g.metrics.toi ?? null).filter((v) => v !== null && v > 0);
    const sortedMins = [...minsArr].sort((a, b) => a - b);
    const normalMin = sortedMins.length ? sortedMins[Math.floor(sortedMins.length / 2)] : null;

    const injReportMs = injuryInfo?.dateISO ? new Date(injuryInfo.dateISO).getTime() : 0;
    const gapThresholdDays = sport === 'nfl' || sport === 'ncaaf' ? 12 : sport === 'soccer' ? 14 : 6;
    const hasCurrentInjury = injuryInfo && injuryInfo.tier !== 'active';

    // Chronological oldest -> newest for gap calculation & timeline chart!
    const chronological = [...last10NewestFirst].reverse();
    let playedAfterReportCount = 0;
    let earlyExitCount = 0;
    let absenceReturnCount = 0;

    chronological.forEach((g, idx) => {
      const minVal = g.metrics.min ?? g.metrics.toi ?? null;

      // 1) Gap since previous game (missed games / prior injury spell)
      if (idx > 0 && g.ts > 0 && chronological[idx - 1].ts > 0) {
        const gapDays = Math.round((g.ts - chronological[idx - 1].ts) / 86400000);
        g.gapDays = gapDays;
        if (gapDays >= gapThresholdDays) {
          absenceReturnCount++;
          g.flags.push({
            type: 'return',
            icon: '🔄',
            text: `Regreso tras ${gapDays} días sin jugar (posible baja o descanso previo)`,
          });
        }
      }

      // 2) Sharp drop in minutes -> possible in-game injury exit or minutes restriction!
      if (normalMin && normalMin >= 14 && minVal !== null && minVal > 0 && minVal < normalMin * 0.56) {
        earlyExitCount++;
        const isLastGameBeforeInjury =
          hasCurrentInjury && idx === chronological.length - 1 && (!injReportMs || Math.abs(injReportMs - g.ts) <= 5 * 86400000);
        g.flags.push({
          type: 'exit',
          icon: '⚠️',
          text: isLastGameBeforeInjury
            ? `Jugó solo ${minVal} min (normal: ~${Math.round(normalMin)} min) justo antes del reporte médico — posible momento de lesión`
            : `Minutos muy reducidos: ${minVal} min vs ~${Math.round(normalMin)} min normales (posible salida por molestia o restricción)`,
        });
      }

      // 3) Played AFTER or ON active injury report date
      if (hasCurrentInjury && injReportMs > 0 && g.ts >= injReportMs - 24 * 3600 * 1000) {
        playedAfterReportCount++;
        g.flags.push({
          type: 'injured_play',
          icon: '🩹',
          text: `Jugó con reporte médico vigente (${injuryInfo.bodyPart || injuryInfo.status})`,
        });
      }
    });

    // Analyze Last 3 vs Previous 7 games (crucial for players playing through injury!)
    const primaryKey = activeMetrics[0]?.key || 'pts';
    const primaryLabel = activeMetrics[0]?.label || 'Stat';
    const last3 = last10NewestFirst.slice(0, Math.min(3, last10NewestFirst.length));
    const prev7 = last10NewestFirst.slice(3);

    const avgOf = (arr, k) => (arr.length ? +(arr.reduce((s, g) => s + (g.metrics[k] || 0), 0) / arr.length).toFixed(1) : null);
    const last3Primary = avgOf(last3, primaryKey);
    const prev7Primary = avgOf(prev7, primaryKey);
    const deltaPct =
      prev7Primary && prev7Primary > 0 && last3Primary !== null
        ? +(((last3Primary - prev7Primary) / prev7Primary) * 100).toFixed(1)
        : null;

    const last3Min = normalMin !== null ? avgOf(last3, 'min') ?? avgOf(last3, 'toi') : null;
    const prev7Min = normalMin !== null && prev7.length ? avgOf(prev7, 'min') ?? avgOf(prev7, 'toi') : null;

    const last3Summary = {
      primaryKey,
      primaryLabel,
      last3Avg: last3Primary,
      prev7Avg: prev7Primary,
      deltaPct,
      last3Min,
      prev7Min,
      playedAfterReportCount,
      earlyExitCount,
      absenceReturnCount,
      last3Games: last3.map((g) => ({
        dateShort: g.dateShortEs,
        opp: `${g.atVs} ${g.oppAbbr}`,
        val: g.metrics[primaryKey] ?? 0,
        min: g.metrics.min ?? g.metrics.toi ?? null,
        res: g.resultEs,
        hasFlag: g.flags.length > 0,
      })),
    };

    const result = {
      athleteId,
      gamesCount: chronological.length,
      chronological, // Oldest -> Newest (for bar chart left->right)
      newestFirst: last10NewestFirst,
      metrics: activeMetrics,
      normalMin: normalMin ? +normalMin.toFixed(1) : null,
      last3Summary,
      injuryInfo,
    };

    fullGamelogCache.set(key, { ts: Date.now(), data: result });
    return result;
  } catch {
    return null;
  }
}

// =========================================================================
// 4. TEAM GAME BOXSCORE FETCHER (FOR CORNERS, SHOTS, CARDS, GOALS, POINTS)
// =========================================================================
export async function fetchTeamGameBoxscore(leaguePath, eventId, teamId) {
  if (!leaguePath || !eventId) return null;
  const key = `${leaguePath}:${eventId}:${teamId}`;
  const cached = teamBoxscoreCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;

  try {
    const data = await fetchJsonSmart(`${ESPN_SITE}/${leaguePath}/summary?event=${eventId}`);
    const teams = data?.boxscore?.teams || [];
    if (teams.length < 2) return null;
    const me = teams.find((t) => String(t.team?.id) === String(teamId)) || teams[0];
    const opp = teams.find((t) => t !== me) || teams[1];
    const oppMap = new Map((opp.statistics || []).map((s) => [s.name || s.label, s.displayValue ?? '—']));

    const TEAM_STAT_ES = {
      wonCorners: '🚩 Tiros de Esquina (Córners)',
      totalShots: '🏹 Tiros Totales',
      shotsOnTarget: '🥅 Tiros al Arco',
      yellowCards: '🟨 Tarjetas Amarillas',
      redCards: '🟥 Tarjetas Rojas',
      foulsCommitted: '⚠️ Faltas Cometidas',
      saves: '🧤 Atajadas',
      possessionPct: '⚽ Posesión %',
      accuratePasses: '👟 Pases Precisos',
      totalPasses: '👟 Pases Totales',
      passPct: '🎯 Precisión Pases',
      effectiveTackles: '🛡️ Entradas Exitosas',
      interceptions: '🔄 Intercepciones',
      blockedShots: '🧱 Tiros Bloqueados',
      offsides: '🚩 Fueras de Lugar',
      fieldGoalsMade_fieldGoalsAttempted: '🏀 Tiros de Campo',
      threePointFieldGoalsMade_threePointFieldGoalsAttempted: '🌀 Triples',
      freeThrowsMade_freeThrowsAttempted: '🎯 Tiros Libres',
      totalRebounds: '💪 Rebotes Totales',
      assists: '🤝 Asistencias',
      steals: '⚡ Robos',
      blocks: '🧱 Bloqueos',
      turnovers: '❌ Pérdidas',
      fouls: '⚠️ Faltas',
      totalYards: '🏈 Yardas Totales',
      netPassingYards: '🎯 Yardas por Pase',
      rushingYards: '🏃 Yardas por Carrera',
      firstDowns: '📏 1ros Downs',
      turnoversLost: '❌ Pérdidas de Balón',
      shotsTotal: '🏒 Tiros a Puerta (SOG)',
      hits: '💥 Golpes (Hits)',
      blockedShotsNHL: '🧱 Tiros Bloqueados',
      powerPlayGoals: '⚡ Goles Power Play',
      faceoffPercent: '🎯 Faceoffs %',
    };

    const stats = [];
    for (const s of (me.statistics || []).slice(0, 18)) {
      const k = s.name || s.label;
      if (!k || s.displayValue === undefined) continue;
      const niceKey = String(k).replace(/-/g, '_');
      stats.push({
        key: k,
        label: TEAM_STAT_ES[k] || TEAM_STAT_ES[niceKey] || s.label || s.abbreviation || k,
        myVal: String(s.displayValue),
        oppVal: String(oppMap.get(k) ?? '—'),
      });
    }

    const out = {
      myTeam: me.team?.shortDisplayName || me.team?.displayName || 'Equipo',
      oppTeam: opp.team?.shortDisplayName || opp.team?.displayName || 'Rival',
      stats,
    };
    teamBoxscoreCache.set(key, { ts: Date.now(), data: out });
    return out;
  } catch {
    return null;
  }
}

// =========================================================================
// 5. COLLECT COMPLETE ROSTER OF INJURED + PLAYING-INJURED + KEY ACTIVE PLAYERS
// =========================================================================
export function buildMatchMedicalRoster(match, deep) {
  const seen = new Set();
  const roster = [];

  const pushPlayer = (entry) => {
    const norm = `${entry.teamSide}:${(entry.name || '').toLowerCase().trim()}`;
    if (!entry.name || seen.has(norm)) return;
    seen.add(norm);
    roster.push(entry);
  };

  const addInjuriesForSide = (list, side, teamName) => {
    for (const inj of list || []) {
      const cls = classifyInjuryStatus(inj.status);
      const id = inj.id || '';
      const bodyRaw = inj.bodyPart || inj.detail || '';
      pushPlayer({
        id,
        name: inj.name,
        pos: inj.pos || '',
        headshot: inj.headshot || fallbackHeadshot(match.sport, id),
        teamSide: side,
        teamName,
        status: inj.status || 'Duda',
        tier: cls.tier,
        badge: cls.badge,
        shortBadge: cls.shortBadge,
        cls: cls.cls,
        priority: cls.priority,
        dateISO: inj.dateISO || '',
        dateShort: inj.dateISO ? formatDateFullEs(inj.dateISO).short : '',
        bodyPart: translateInjuryPart(bodyRaw),
        returnDate: inj.returnDate || '',
        shortComment: inj.shortComment || inj.detail || '',
      });
    }
  };

  addInjuriesForSide(deep?.injuries?.home, 'home', match.home.name);
  addInjuriesForSide(deep?.injuries?.away, 'away', match.away.name);

  // Add key active stars from playerProps so user can ALWAYS inspect Last 10 bars even with 0 injuries!
  for (const pl of (deep?.playerProps?.players || []).slice(0, 10)) {
    const cls = classifyInjuryStatus('Active');
    pushPlayer({
      id: String(pl.id || ''),
      name: pl.name,
      pos: pl.pos || '',
      headshot: pl.headshot || fallbackHeadshot(match.sport, pl.id),
      teamSide: pl.teamSide,
      teamName: pl.teamName,
      status: 'Activo',
      tier: 'active',
      badge: cls.badge,
      shortBadge: 'ACTIVO',
      cls: cls.cls,
      priority: 1,
      dateISO: '',
      dateShort: '',
      bodyPart: '',
      returnDate: '',
      shortComment: pl.roleHint || 'Titular / Jugador clave disponible',
    });
  }

  // Also grab starters from summary.rosters (Soccer / EuroLeague / others where playerProps might be smaller)
  if (roster.filter((x) => x.tier === 'active').length < 4 && Array.isArray(deep?.rawSummary?.rosters)) {
    for (const rb of deep.rawSummary.rosters) {
      const side = String(rb.team?.id || '') === String(match.home.id) ? 'home' : 'away';
      const tName = side === 'home' ? match.home.name : match.away.name;
      for (const p of (rb.roster || []).filter((x) => x.starter).slice(0, 4)) {
        const id = extractEspnAthleteId(p.athlete);
        const cls = classifyInjuryStatus('Active');
        pushPlayer({
          id,
          name: p.athlete?.displayName || p.athlete?.shortName || '',
          pos: p.position?.abbreviation || '',
          headshot: p.athlete?.headshot?.href || fallbackHeadshot(match.sport, id),
          teamSide: side,
          teamName: tName,
          status: 'Activo',
          tier: 'active',
          badge: cls.badge,
          shortBadge: 'TITULAR',
          cls: cls.cls,
          priority: 1,
          dateISO: '',
          dateShort: '',
          bodyPart: '',
          returnDate: '',
          shortComment: 'Titular confirmado',
        });
      }
    }
  }

  const outCount = roster.filter((p) => p.tier === 'out').length;
  const injuredPlayingCount = roster.filter((p) => p.tier === 'playing_injured' || p.tier === 'doubtful').length;
  const activeCount = roster.filter((p) => p.tier === 'active').length;

  return { roster, outCount, injuredPlayingCount, activeCount };
}

// =========================================================================
// 6. INTERACTIVE MOUNT INSIDE SECTION 1 ("1. Información Clave del Partido")
// =========================================================================
export function mountInjuryAndLast10Center(containerEl, match, deep) {
  if (!containerEl) return;

  const { roster, outCount, injuredPlayingCount, activeCount } = buildMatchMedicalRoster(match, deep);
  let mode = 'players'; // 'players' | 'teams'
  let teamSideFilter = 'all'; // 'all' | 'home' | 'away'
  let selectedPlayerIdx = roster.findIndex((p) => (p.tier === 'playing_injured' || p.tier === 'doubtful') && p.id);
  if (selectedPlayerIdx < 0) selectedPlayerIdx = roster.findIndex((p) => p.tier === 'out' && p.id);
  if (selectedPlayerIdx < 0) selectedPlayerIdx = roster.findIndex((p) => p.id);
  if (selectedPlayerIdx < 0) selectedPlayerIdx = 0;

  let activeMetricKey = null;
  let customLineVal = null;
  let selectedBarIdx = -1; // index inside chronological (default newest game!)
  let showFullTable = false;
  let currentLogData = null;
  let loadingLog = false;
  // V37: 1-tap L10 context filters & manual "Con vs Sin compañero X" (Outlier + Props.Cash)
  let l10CtxFilter = 'all'; // 'all' | 'home' | 'away' | 'highmin' | 'weakdef'
  let teammateId = '';
  let teammateName = '';
  let teammateEventIds = null; // Set of eventIds where selected teammate played
  let teammateMode = 'all'; // 'all' | 'with' | 'without'
  let loadingTeammate = false;

  // Team L10 state
  let teamChartSide = 'home';
  let teamMetricKey = 'gf'; // 'gf' | 'ga' | 'total'
  let selectedTeamBarIdx = -1;
  let teamBoxCacheLocal = new Map();

  const renderSelectedGameDetail = (log) => {
    const games = log.chronological;
    if (!games.length) return '';
    const idx = selectedBarIdx >= 0 && selectedBarIdx < games.length ? selectedBarIdx : games.length - 1;
    const g = games[idx];
    const resCls = g.resultEs === 'G' ? 'res-w' : g.resultEs === 'P' ? 'res-l' : 'res-d';

    const flagsHtml = g.flags.length
      ? `<div class="l10-game-flags">${g.flags
          .map((f) => `<div class="l10-flag-pill flag-${f.type}">${f.icon} ${esc(f.text)}</div>`)
          .join('')}</div>`
      : `<div class="l10-flag-pill flag-ok">✅ Partido completo sin anomalías físicas detectadas</div>`;

    return `
      <div class="l10-game-detail-card">
        <div class="l10-gd-head">
          <div class="l10-gd-title">
            ${g.oppLogo ? `<img src="${esc(g.oppLogo)}" alt="" class="l10-opp-logo" />` : ''}
            <div>
              <strong>📅 ${esc(g.dateFullEs)}</strong>
              <div class="l10-gd-sub">${esc(g.atVs)} ${esc(g.oppName)} ${g.leagueAbbr ? `· ${esc(g.leagueAbbr)}` : ''}</div>
            </div>
          </div>
          ${
            g.score
              ? `<span class="l10-res-badge ${resCls}">${esc(g.resultEs)} ${esc(g.score)}</span>`
              : ''
          }
        </div>
        ${flagsHtml}
        <div class="l10-allstats-title">📊 Todo lo que hizo en este partido (Estadísticas Oficiales):</div>
        <div class="l10-allstats-grid">
          ${g.allStats
            .map(
              (st) => `
              <div class="l10-stat-cell">
                <span class="l10-sc-lbl">${esc(st.labelEs)}</span>
                <strong class="l10-sc-val">${esc(st.raw)}</strong>
              </div>`
            )
            .join('')}
        </div>
      </div>
    `;
  };

  const renderLast3MedicalVerdict = (player, log) => {
    const s = log.last3Summary;
    const isInjured = player.tier !== 'active';
    const hasFlags = s.playedAfterReportCount > 0 || s.earlyExitCount > 0 || s.absenceReturnCount > 0;
    if (!isInjured && !hasFlags) return '';

    let headline = '';
    let tone = 'warn';
    if (player.tier === 'out') {
      headline =
        s.earlyExitCount > 0
          ? `🚫 BAJA CONFIRMADA (${player.bodyPart || 'Lesión'}) — Detectamos salida temprana / minutos limitados antes de ser descartado.`
          : `🚫 BAJA CONFIRMADA (${player.bodyPart || 'Lesión'}) — Así venía rindiendo en sus últimos 3 partidos antes de causar baja:`;
      tone = 'out';
    } else if (s.playedAfterReportCount > 0) {
      if (s.deltaPct !== null && s.deltaPct <= -12) {
        headline = `🩹 YA JUGÓ ${s.playedAfterReportCount} PARTIDO(S) CON ESTA LESIÓN — Su rendimiento bajó ${s.deltaPct}% en los últimos 3 juegos`;
        tone = 'out';
      } else if (s.deltaPct !== null && s.deltaPct >= 5) {
        headline = `🩹 YA JUGÓ ${s.playedAfterReportCount} PARTIDO(S) CON ESTA LESIÓN — Mantuvo/subió su nivel (+${s.deltaPct}%) en los últimos 3`;
        tone = 'ok';
      } else {
        headline = `🩹 YA JUGÓ ${s.playedAfterReportCount} PARTIDO(S) CON ESTA LESIÓN — Comportamiento estable en los últimos 3 juegos`;
        tone = 'warn';
      }
    } else {
      headline = `🩹 LESIONADO / EN DUDA (${player.bodyPart || player.status}) — Aún sin partido posterior al reporte${player.dateShort ? ` (${player.dateShort})` : ''}. Así jugó sus últimos 3 partidos:`;
      tone = 'warn';
    }

    const compParts = [];
    if (s.last3Avg !== null) {
      compParts.push(
        `Últ. 3 juegos: <strong>${s.last3Avg} ${esc(s.primaryLabel)}</strong>${
          s.prev7Avg !== null
            ? ` vs otros ${log.gamesCount - 3}: <strong>${s.prev7Avg}</strong>${s.deltaPct !== null && Number.isFinite(s.deltaPct) ? ` (${s.deltaPct >= 0 ? '+' : ''}${s.deltaPct}%)` : ''}`
            : ''
        }`
      );
    }
    if (s.last3Min !== null && s.prev7Min !== null) {
      compParts.push(`Minutos: <strong>${s.last3Min} min</strong> vs <strong>${s.prev7Min} min</strong> normales`);
    }

    return `
      <div class="med-last3-box tone-${tone}">
        <div class="ml3-head">${esc(headline)}</div>
        ${compParts.length ? `<div class="ml3-comp">${compParts.join(' · ')}</div>` : ''}
        <div class="ml3-chips">
          ${s.last3Games
            .map(
              (lg) =>
                `<span class="ml3-chip ${lg.hasFlag ? 'has-flag' : ''}">${lg.hasFlag ? '⚠️ ' : ''}${esc(lg.dateShort)} ${esc(lg.opp)}: <strong>${lg.val} ${esc(s.primaryLabel)}</strong>${lg.min !== null ? ` (${lg.min}m)` : ''} ${esc(lg.res)}</span>`
            )
            .join('')}
        </div>
      </div>
    `;
  };

  const renderPlayerInspector = () => {
    const player = roster[selectedPlayerIdx];
    if (!player) {
      return `<div class="l10-empty">No hay jugadores con expediente oficial publicado aún para este partido. Cambia a <strong>🏟️ Equipos (Últ. 10)</strong> arriba para ver las gráficas de equipo.</div>`;
    }

    const headHtml = `
      <div class="l10-player-hero ${player.cls}">
        <div class="l10-ph-left">
          ${
            player.headshot
              ? `<img src="${esc(player.headshot)}" alt="" class="l10-avatar" onerror="this.remove()" />`
              : `<div class="l10-avatar l10-avatar-ph">${match.emoji}</div>`
          }
          <div>
            <div class="l10-ph-name">${esc(player.name)} ${player.pos ? `<span class="l10-pos">${esc(player.pos)}</span>` : ''}</div>
            <div class="l10-ph-team">${player.teamSide === 'home' ? '🏠' : '✈️'} ${esc(player.teamName)}${player.bodyPart ? ` · <strong>${esc(player.bodyPart)}</strong>` : ''}${player.dateShort ? ` · Reporte: ${esc(player.dateShort)}` : ''}${player.returnDate ? ` · Retorno est.: ${esc(player.returnDate)}` : ''}</div>
            ${player.shortComment ? `<div class="l10-ph-note">${esc(player.shortComment)}</div>` : ''}
          </div>
        </div>
        <span class="med-big-status ${player.cls}">${esc(player.badge)}</span>
      </div>
    `;

    if (loadingLog) {
      return `${headHtml}<div class="l10-loading">⏳ Descargando los últimos 10 partidos oficiales de ${esc(player.name)}...</div>`;
    }

    if (!currentLogData || !currentLogData.chronological.length) {
      return `${headHtml}<div class="l10-empty">ℹ️ No hay historial reciente de últimos 10 partidos publicado por la liga para <strong>${esc(player.name)}</strong> (puede ser baja de larga duración o sin minutos recientes).</div>`;
    }

    const log = currentLogData;
    const metric = log.metrics.find((x) => x.key === activeMetricKey) || log.metrics[0];
    activeMetricKey = metric.key;

    const allGames = log.chronological;
    const highMinCut = match.sport === 'soccer' ? 60 : match.sport === 'nhl' ? 14 : match.sport === 'nfl' || match.sport === 'ncaaf' ? 1 : 28;
    const parseTotalFromScore = (scStr) => {
      const m = String(scStr || '').match(/(\d+)\s*[-–]\s*(\d+)/);
      return m ? Number(m[1]) + Number(m[2]) : null;
    };
    const scoreTotals = allGames.map((g) => parseTotalFromScore(g.score)).filter((v) => v !== null);
    const medianScoreTotal = scoreTotals.length
      ? [...scoreTotals].sort((a, b) => a - b)[Math.floor(scoreTotals.length / 2)]
      : null;

    // Apply 1-tap context filter + optional "Con / Sin compañero" split
    const applyCtxFilter = (list) =>
      list.filter((g) => {
        if (l10CtxFilter === 'home' && g.atVs !== 'vs') return false;
        if (l10CtxFilter === 'away' && g.atVs !== '@') return false;
        if (l10CtxFilter === 'highmin') {
          const mv = g.metrics.min ?? g.metrics.toi ?? null;
          if (mv === null || mv < highMinCut) return false;
        }
        if (l10CtxFilter === 'weakdef' && medianScoreTotal !== null) {
          const tot = parseTotalFromScore(g.score);
          if (tot === null || tot < medianScoreTotal) return false;
        }
        if (teammateEventIds && teammateMode === 'with' && !teammateEventIds.has(g.eventId)) return false;
        if (teammateEventIds && teammateMode === 'without' && teammateEventIds.has(g.eventId)) return false;
        return true;
      });

    const filteredGames = applyCtxFilter(allGames);
    const games = filteredGames.length ? filteredGames : allGames;
    const filterWasEmpty = filteredGames.length === 0 && (l10CtxFilter !== 'all' || teammateMode !== 'all');

    const vals = games.map((g) => Number(g.metrics[metric.key] || 0));
    const totalVal = +vals.reduce((a, b) => a + b, 0).toFixed(1);
    const avgVal = +(totalVal / Math.max(1, vals.length)).toFixed(1);
    const maxVal = Math.max(1, ...vals);
    const last3Vals = vals.slice(-3);
    const last3Avg = +(last3Vals.reduce((a, b) => a + b, 0) / Math.max(1, last3Vals.length)).toFixed(1);
    const defaultLine = Math.max(0.5, Math.floor(avgVal) - 0.5);
    const activeLine = customLineVal !== null ? customLineVal : defaultLine;
    const hitCnt = vals.filter((v) => v > activeLine).length;
    const hitPct = Math.round((hitCnt / Math.max(1, vals.length)) * 100);
    const hitCls = hitPct >= 80 ? 'hi' : hitPct >= 60 ? 'mid' : 'lo';
    const avgLineBottomPx = Math.round(37 + Math.min(0.98, Math.max(0.06, activeLine / Math.max(maxVal, activeLine + 0.5))) * 92);
    const activeIdx = selectedBarIdx >= 0 && selectedBarIdx < games.length ? selectedBarIdx : games.length - 1;

    // Build same-team teammates list for manual "Con vs Sin compañero X" dropdown
    const teammates = roster.filter(
      (r) => r.teamSide === player.teamSide && r.id && String(r.id) !== String(player.id)
    );
    let teammateSplitHtml = '';
    if (loadingTeammate) {
      teammateSplitHtml = `<div class="l10-onoff-box">⏳ Cruzando partidos reales CON vs SIN <strong>${esc(teammateName)}</strong>...</div>`;
    } else if (teammateId && teammateEventIds) {
      const withG = allGames.filter((g) => teammateEventIds.has(g.eventId));
      const withoutG = allGames.filter((g) => !teammateEventIds.has(g.eventId));
      const avgOfG = (arr) =>
        arr.length ? +(arr.reduce((s, g) => s + Number(g.metrics[metric.key] || 0), 0) / arr.length).toFixed(1) : null;
      const hitOfG = (arr) =>
        arr.length ? `${arr.filter((g) => Number(g.metrics[metric.key] || 0) > activeLine).length}/${arr.length}` : '0/0';
      const avgW = avgOfG(withG);
      const avgWo = avgOfG(withoutG);
      const delta = avgW !== null && avgWo !== null ? +(avgWo - avgW).toFixed(1) : null;
      teammateSplitHtml = `
        <div class="l10-onoff-box">
          <div class="l10-onoff-top">
            <span>🤝 <strong>Impacto Con vs Sin ${esc(teammateName)}</strong> (${esc(metric.label)}):</span>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              <button type="button" class="pill ${teammateMode === 'all' ? 'active' : ''}" data-l10-tmmode="all">Todos (${allGames.length})</button>
              <button type="button" class="pill ${teammateMode === 'with' ? 'active' : ''}" data-l10-tmmode="with">CON (${withG.length})</button>
              <button type="button" class="pill ${teammateMode === 'without' ? 'active' : ''}" data-l10-tmmode="without">SIN (${withoutG.length})</button>
            </div>
          </div>
          <div class="l10-onoff-stats">
            <span>✅ <strong>CON ${esc(teammateName)}:</strong> ${avgW !== null ? `${avgW} prom. (${hitOfG(withG)} >+${activeLine})` : 'Sin juegos juntos en L10'}</span>
            <span>🚫 <strong>SIN ${esc(teammateName)}:</strong> ${avgWo !== null ? `${avgWo} prom. (${hitOfG(withoutG)} >+${activeLine})` : 'Siempre jugaron juntos en L10'}</span>
            ${
              delta !== null
                ? `<span style="font-weight:900;color:${delta >= 0.8 ? '#34d399' : delta <= -0.8 ? '#f87171' : '#cbd5e1'}">Δ SIN compañero: ${delta >= 0 ? '+' : ''}${delta}</span>`
                : ''
            }
          </div>
        </div>
      `;
    }

    // Minutes Trend (L3/L5 vs full L10) when minutes exist
    const minSeries = games.map((g) => Number(g.metrics.min ?? g.metrics.toi ?? 0)).filter((x) => x > 0);
    let minTrendHtml = '';
    if (minSeries.length >= 4) {
      const minAll = minSeries.reduce((a, b) => a + b, 0) / minSeries.length;
      const minRec = minSeries.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, minSeries.length);
      const diffM = +(minRec - minAll).toFixed(1);
      const clsM = diffM >= 1.5 ? '#34d399' : diffM <= -1.5 ? '#f87171' : '#94a3b8';
      minTrendHtml = `<div class="l10-kpi"><span>⏱️ Minutos (L3 vs L${minSeries.length})</span><strong style="color:${clsM}">${minRec.toFixed(1)}m (${diffM >= 0 ? '+' : ''}${diffM})</strong></div>`;
    }

    const barsHtml = games
      .map((g, idx) => {
        const v = Number(g.metrics[metric.key] || 0);
        const hPct = Math.max(6, Math.round((v / Math.max(maxVal, activeLine + 0.5)) * 100));
        const barTone = v > activeLine ? 'bar-hi' : 'bar-low';
        const isSel = idx === activeIdx;
        const flagIc = g.flags.length ? g.flags[0].icon : '';
        return `
          <button type="button" class="l10-bar-col ${isSel ? 'selected' : ''}" data-l10-bar="${idx}" title="Clic para ver todo lo que hizo el ${esc(g.dateFullEs)} (${esc(g.atVs)} ${esc(g.oppName)})">
            <span class="l10-bar-flag">${flagIc}</span>
            <span class="l10-bar-val">${v}</span>
            <div class="l10-bar-track">
              <div class="l10-bar-fill ${barTone}" style="height:${hPct}%"></div>
            </div>
            <span class="l10-bar-opp">${esc(g.oppAbbr)}</span>
            <span class="l10-bar-date">${esc(g.dateShortEs)}</span>
          </button>
        `;
      })
      .join('');

    const fullTableHtml = showFullTable
      ? `<div class="mt-table-scroll" style="margin-top:10px">
           <table class="mt-table">
             <thead>
               <tr>
                 <th>Fecha / Día</th>
                 <th>Rival</th>
                 <th>Res.</th>
                 ${log.newestFirst[0].allStats.map((st) => `<th>${esc(st.label)}</th>`).join('')}
               </tr>
             </thead>
             <tbody>
               ${log.newestFirst
                 .map(
                   (g) => `
                   <tr>
                     <td style="white-space:nowrap"><strong>${esc(g.dayShortEs)} ${esc(g.dateShortEs)}</strong>${g.flags.length ? ` ${g.flags[0].icon}` : ''}</td>
                     <td style="white-space:nowrap">${esc(g.atVs)} ${esc(g.oppAbbr)}</td>
                     <td><strong>${esc(g.resultEs)}</strong> ${esc(g.score)}</td>
                     ${g.allStats.map((st) => `<td style="font-family:'JetBrains Mono',monospace">${esc(st.raw)}</td>`).join('')}
                   </tr>`
                 )
                 .join('')}
             </tbody>
           </table>
         </div>`
      : '';

    return `
      ${headHtml}
      ${renderLast3MedicalVerdict(player, log)}
      <div class="l10-metric-pills">
        ${log.metrics
          .map(
            (md) =>
              `<button type="button" class="pill ${md.key === metric.key ? 'active' : ''}" data-l10-metric="${esc(md.key)}">${esc(md.label)}</button>`
          )
          .join('')}
      </div>
      <div class="l10-ctx-filter-bar">
        <div class="l10-ctx-pills">
          <button type="button" class="pill ${l10CtxFilter === 'all' ? 'active' : ''}" data-l10-ctx="all">🌐 Todos (${allGames.length})</button>
          <button type="button" class="pill ${l10CtxFilter === 'home' ? 'active' : ''}" data-l10-ctx="home">🏠 Solo Casa</button>
          <button type="button" class="pill ${l10CtxFilter === 'away' ? 'active' : ''}" data-l10-ctx="away">✈️ Solo Visita</button>
          ${log.normalMin ? `<button type="button" class="pill ${l10CtxFilter === 'highmin' ? 'active' : ''}" data-l10-ctx="highmin">⏱️ +${highMinCut} min</button>` : ''}
          ${medianScoreTotal !== null ? `<button type="button" class="pill ${l10CtxFilter === 'weakdef' ? 'active' : ''}" data-l10-ctx="weakdef">🎯 Ritmo Alto / Rival Débil</button>` : ''}
        </div>
        ${
          teammates.length
            ? `<label class="l10-tm-select-wrap">
                 <span>🤝 Con/Sin:</span>
                 <select id="selL10Teammate" class="mini-select">
                   <option value="">— Elegir compañero —</option>
                   ${teammates
                     .slice(0, 10)
                     .map(
                       (tm) =>
                         `<option value="${esc(tm.id)}" ${String(tm.id) === String(teammateId) ? 'selected' : ''}>${esc(tm.name)}${tm.tier === 'out' ? ' (BAJA)' : tm.tier === 'playing_injured' ? ' (DUDA)' : ''}</option>`
                     )
                     .join('')}
                 </select>
               </label>`
            : ''
        }
      </div>
      ${filterWasEmpty ? `<div style="font-size:11px;color:#fbbf24;margin-bottom:6px">⚠️ Sin partidos con ese filtro exacto en los últimos ${allGames.length} juegos — mostrando muestra completa.</div>` : ''}
      ${teammateSplitHtml}
      <div class="l10-kpi-strip">
        <div class="l10-kpi"><span>Total (${games.length} juegos)</span><strong>${totalVal}</strong></div>
        <div class="l10-kpi"><span>Promedio L${games.length}</span><strong style="color:#34d399">${avgVal}</strong></div>
        <div class="l10-kpi"><span>Últimos 3 juegos</span><strong style="color:${last3Avg >= avgVal ? '#34d399' : '#fbbf24'}">${last3Avg}</strong></div>
        <div class="l10-kpi"><span>Máx / Mín</span><strong>${Math.max(...vals)} / ${Math.min(...vals)}</strong></div>
        ${minTrendHtml}
      </div>
      <div class="l10-line-controls">
        <div class="l10-line-btns">
          <span style="color:#cbd5e1">🎯 Línea interactiva:</span>
          <button type="button" class="l10-step-btn" id="btnL10LineDown">−1</button>
          <strong style="font-family:'JetBrains Mono',monospace;color:#fff;min-width:44px;text-align:center">+${activeLine}</strong>
          <button type="button" class="l10-step-btn" id="btnL10LineUp">+1</button>
          ${customLineVal !== null ? `<button type="button" class="l10-step-btn" id="btnL10LineReset" title="Restaurar línea sugerida">↺</button>` : ''}
        </div>
        <span class="l10-hit-pill ${hitCls}">Cumplido L${games.length}: ${hitCnt}/${games.length} (${hitPct}%)</span>
      </div>
      <div class="l10-chart-box">
        <div class="l10-chart-hint">📊 <strong>${esc(metric.label)} — Últimos ${games.length} partidos</strong> (verde = supera +${activeLine} · toca cualquier barra para ver el juego completo):</div>
        <div class="l10-bars-stage">
          <div class="l10-bars-inner">
            <div class="l10-avg-line" style="bottom:${avgLineBottomPx}px"><span>Línea ${activeLine}</span></div>
            <div class="l10-bars-grid">${barsHtml}</div>
          </div>
        </div>
      </div>
      ${renderSelectedGameDetail({ ...log, chronological: games })}
      <div style="margin-top:8px;display:flex;justify-content:flex-end">
        <button type="button" class="btn btn-ghost btn-sm" id="btnToggleL10FullTable">
          ${showFullTable ? '▲ Ocultar tabla completa' : `📋 Ver tabla completa de los ${games.length} partidos`}
        </button>
      </div>
      ${fullTableHtml}
    `;
  };

  const renderTeamInspector = () => {
    const isHome = teamChartSide === 'home';
    const team = isHome ? match.home : match.away;
    const rawGames = isHome ? deep?.homeGames || [] : deep?.awayGames || [];
    const games = [...rawGames].slice(0, 10).reverse(); // oldest -> newest
    if (!games.length) {
      return `<div class="l10-empty">No hay historial de últimos 10 partidos oficiales disponible para ${esc(team.name)}.</div>`;
    }

    const scoreLbl = match.sport === 'soccer' || match.sport === 'nhl' ? 'Goles' : match.sport === 'mlb' ? 'Carreras' : 'Puntos';
    const valOf = (g) => (teamMetricKey === 'gf' ? g.myScore : teamMetricKey === 'ga' ? g.oppScore : g.totalScore);
    const vals = games.map(valOf);
    const totalVal = vals.reduce((a, b) => a + b, 0);
    const avgVal = +(totalVal / games.length).toFixed(1);
    const maxVal = Math.max(1, ...vals);
    const selIdx = selectedTeamBarIdx >= 0 && selectedTeamBarIdx < games.length ? selectedTeamBarIdx : games.length - 1;
    const selGame = games[selIdx];
    const dSel = formatDateFullEs(selGame.dateISO);
    const boxKey = `${selGame.eventId}:${team.id}`;
    const boxData = teamBoxCacheLocal.get(boxKey);

    return `
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-bottom:8px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="pill ${isHome ? 'active' : ''}" data-tside="home">🏠 ${esc(match.home.name)}</button>
          <button type="button" class="pill ${!isHome ? 'active' : ''}" data-tside="away">✈️ ${esc(match.away.name)}</button>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap">
          <button type="button" class="pill ${teamMetricKey === 'gf' ? 'active' : ''}" data-tmet="gf">${scoreLbl} a Favor</button>
          <button type="button" class="pill ${teamMetricKey === 'ga' ? 'active' : ''}" data-tmet="ga">${scoreLbl} Recibidos</button>
          <button type="button" class="pill ${teamMetricKey === 'total' ? 'active' : ''}" data-tmet="total">Total Partido</button>
        </div>
      </div>

      <div class="l10-kpi-strip">
        <div class="l10-kpi"><span>Total (${games.length} juegos)</span><strong>${totalVal}</strong></div>
        <div class="l10-kpi"><span>Promedio L${games.length}</span><strong style="color:#34d399">${avgVal}</strong></div>
        <div class="l10-kpi"><span>Récord L${games.length}</span><strong>${games.filter((x) => x.result === 'W').length}G-${games.filter((x) => x.result === 'D').length ? `${games.filter((x) => x.result === 'D').length}E-` : ''}${games.filter((x) => x.result === 'L').length}P</strong></div>
        <div class="l10-kpi"><span>Máx / Mín</span><strong>${Math.max(...vals)} / ${Math.min(...vals)}</strong></div>
      </div>

      <div class="l10-chart-box">
        <div class="l10-chart-hint">🏟️ <strong>${esc(team.name)} — Últimos ${games.length} partidos</strong> (toca cualquier barra para cargar córners, tiros, tarjetas, pases, rebotes y estadísticas completas de ese día):</div>
        <div class="l10-bars-grid">
          ${games
            .map((g, idx) => {
              const v = valOf(g);
              const hPct = Math.max(8, Math.round((v / maxVal) * 100));
              const dF = formatDateFullEs(g.dateISO);
              const tone = g.result === 'W' ? 'bar-hi' : g.result === 'D' ? 'bar-mid' : 'bar-low';
              return `
                <button type="button" class="l10-bar-col ${idx === selIdx ? 'selected' : ''}" data-tbar="${idx}">
                  <span class="l10-bar-flag">${g.result === 'W' ? '✅' : g.result === 'L' ? '❌' : '➖'}</span>
                  <span class="l10-bar-val">${v}</span>
                  <div class="l10-bar-track"><div class="l10-bar-fill ${tone}" style="height:${hPct}%"></div></div>
                  <span class="l10-bar-opp">${esc(g.oppAbbr || g.oppName.slice(0, 4))}</span>
                  <span class="l10-bar-date">${esc(dF.short)}</span>
                </button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="l10-game-detail-card">
        <div class="l10-gd-head">
          <div>
            <strong>📅 ${esc(dSel.full)}</strong>
            <div class="l10-gd-sub">${selGame.isHome ? 'Local vs' : 'Visita @'} ${esc(selGame.oppName)}</div>
          </div>
          <span class="l10-res-badge ${selGame.result === 'W' ? 'res-w' : selGame.result === 'L' ? 'res-l' : 'res-d'}">${selGame.result === 'W' ? 'G' : selGame.result === 'L' ? 'P' : 'E'} ${esc(selGame.scoreStr)}</span>
        </div>
        ${
          boxData === 'loading'
            ? `<div class="l10-loading">⏳ Cargando córners, tiros, tarjetas y estadísticas oficiales del partido...</div>`
            : boxData && boxData.stats?.length
            ? `<div class="l10-allstats-title">📊 Estadísticas Oficiales del Partido (${esc(boxData.myTeam)} vs ${esc(boxData.oppTeam)}):</div>
               <div class="l10-allstats-grid">
                 ${boxData.stats
                   .map(
                     (st) => `
                     <div class="l10-stat-cell">
                       <span class="l10-sc-lbl">${esc(st.label)}</span>
                       <strong class="l10-sc-val">${esc(st.myVal)} <small style="color:#94a3b8;font-weight:600">vs ${esc(st.oppVal)}</small></strong>
                     </div>`
                   )
                   .join('')}
               </div>`
            : `<div class="l10-empty">ℹ️ Marcador oficial registrado (${esc(selGame.scoreStr)}). No hay desglose adicional publicado para este partido.</div>`
        }
      </div>
    `;
  };

  const loadPlayerLog = async (idx) => {
    const p = roster[idx];
    selectedPlayerIdx = idx;
    activeMetricKey = null;
    customLineVal = null;
    selectedBarIdx = -1;
    showFullTable = false;
    l10CtxFilter = 'all';
    teammateId = '';
    teammateName = '';
    teammateEventIds = null;
    teammateMode = 'all';
    loadingTeammate = false;
    if (!p || !p.id) {
      currentLogData = null;
      loadingLog = false;
      renderAll();
      return;
    }
    loadingLog = true;
    renderAll();
    const data = await fetchFullPlayerLast10(match.leaguePath, match.sport, p.id, p);
    if (selectedPlayerIdx === idx) {
      currentLogData = data;
      loadingLog = false;
      renderAll();
    }
  };

  const loadTeamBox = async (side, barIdx) => {
    const isHome = side === 'home';
    const team = isHome ? match.home : match.away;
    const games = [...(isHome ? deep?.homeGames || [] : deep?.awayGames || [])].slice(0, 10).reverse();
    const g = games[barIdx >= 0 ? barIdx : games.length - 1];
    if (!g?.eventId || !match.leaguePath) return;
    const key = `${g.eventId}:${team.id}`;
    if (teamBoxCacheLocal.has(key) && teamBoxCacheLocal.get(key) !== 'loading') return;
    teamBoxCacheLocal.set(key, 'loading');
    renderAll();
    const data = await fetchTeamGameBoxscore(match.leaguePath, g.eventId, team.id);
    teamBoxCacheLocal.set(key, data || { stats: [] });
    renderAll();
  };

  const renderAll = () => {
    const filteredRoster = roster
      .map((p, origIdx) => ({ ...p, origIdx }))
      .filter((p) => teamSideFilter === 'all' || p.teamSide === teamSideFilter);

    const outPlayers = filteredRoster.filter((p) => p.tier === 'out');
    const injuredPlaying = filteredRoster.filter((p) => p.tier === 'playing_injured' || p.tier === 'doubtful');
    const activePlayers = filteredRoster.filter((p) => p.tier === 'active');

    const renderGroup = (title, list, cls) => {
      if (!list.length) return '';
      return `
        <div class="med-group ${cls}">
          <div class="med-group-title">${title} (${list.length})</div>
          <div class="med-roster-strip">
            ${list
              .map(
                (p) => `
                <button type="button" class="med-player-chip ${p.cls} ${p.origIdx === selectedPlayerIdx ? 'active' : ''}" data-med-idx="${p.origIdx}">
                  ${
                    p.headshot
                      ? `<img src="${esc(p.headshot)}" alt="" class="mpc-img" onerror="this.remove()" />`
                      : `<span class="mpc-img mpc-ph">${p.teamSide === 'home' ? '🏠' : '✈️'}</span>`
                  }
                  <div class="mpc-info">
                    <div class="mpc-name">${esc(p.name)} ${p.pos ? `<small>${esc(p.pos)}</small>` : ''}</div>
                    <div class="mpc-sub">${p.teamSide === 'home' ? '🏠' : '✈️'} ${esc(p.teamName)}${p.bodyPart ? ` · ${esc(p.bodyPart)}` : ''}</div>
                  </div>
                  <span class="mpc-tag ${p.cls}">${esc(p.shortBadge)}</span>
                </button>`
              )
              .join('')}
          </div>
        </div>
      `;
    };

    containerEl.innerHTML = `
      <div class="med-center-card">
        <div class="med-center-head">
          <div>
            <div class="med-big-title">🏥 JUGADORES EN BAJA, LESIONADOS JUGANDO &amp; ÚLTIMOS 10 PARTIDOS</div>
            <div class="med-big-badges">
              <span class="mbb-pill mbb-out">🚫 ${outCount} BAJAS CONFIRMADAS</span>
              <span class="mbb-pill mbb-dtd">🩹 ${injuredPlayingCount} LESIONADOS JUGANDO / DUDA</span>
              <span class="mbb-pill mbb-ok">⭐ ${activeCount} CLAVE ACTIVOS</span>
            </div>
          </div>
          <div class="med-mode-tabs">
            <button type="button" class="pill ${mode === 'players' ? 'active' : ''}" data-med-mode="players">🏥 Jugadores (Últ. 10)</button>
            <button type="button" class="pill ${mode === 'teams' ? 'active' : ''}" data-med-mode="teams">🏟️ Equipos (Córners/Stats Últ. 10)</button>
          </div>
        </div>

        ${
          mode === 'players'
            ? `
              <div class="med-team-filter-row">
                <button type="button" class="pill ${teamSideFilter === 'all' ? 'active' : ''}" data-med-side="all">Ambos Equipos</button>
                <button type="button" class="pill ${teamSideFilter === 'home' ? 'active' : ''}" data-med-side="home">🏠 ${esc(match.home.name)}</button>
                <button type="button" class="pill ${teamSideFilter === 'away' ? 'active' : ''}" data-med-side="away">✈️ ${esc(match.away.name)}</button>
              </div>
              ${
                !outPlayers.length && !injuredPlaying.length
                  ? `<div class="med-clean-notice">✅ Sin bajas ni jugadores lesionados reportados oficialmente en este filtro. Toca cualquier jugador clave abajo para ver su gráfica completa de últimos 10 partidos:</div>`
                  : ''
              }
              ${renderGroup('🚫 JUGADORES EN BAJA CONFIRMADA (OUT / IR)', outPlayers, 'grp-out')}
              ${renderGroup('🩹 LESIONADOS QUE JUEGAN / EN DUDA (DTD / QUESTIONABLE / PROBABLE)', injuredPlaying, 'grp-dtd')}
              ${renderGroup('⭐ JUGADORES CLAVE ACTIVOS (Toca para ver sus últimos 10 partidos)', activePlayers, 'grp-ok')}
              <div class="l10-inspector-wrap">${renderPlayerInspector()}</div>
            `
            : `<div class="l10-inspector-wrap">${renderTeamInspector()}</div>`
        }
      </div>
    `;

    // Bind events
    containerEl.querySelectorAll('[data-med-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        mode = b.dataset.medMode;
        renderAll();
        if (mode === 'teams') loadTeamBox(teamChartSide, selectedTeamBarIdx);
      });
    });

    containerEl.querySelectorAll('[data-med-side]').forEach((b) => {
      b.addEventListener('click', () => {
        teamSideFilter = b.dataset.medSide;
        renderAll();
      });
    });

    containerEl.querySelectorAll('[data-med-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.medIdx);
        loadPlayerLog(idx);
      });
    });

    containerEl.querySelectorAll('[data-l10-metric]').forEach((b) => {
      b.addEventListener('click', () => {
        activeMetricKey = b.dataset.l10Metric;
        customLineVal = null;
        renderAll();
      });
    });

    containerEl.querySelectorAll('[data-l10-ctx]').forEach((b) => {
      b.addEventListener('click', () => {
        l10CtxFilter = b.dataset.l10Ctx || 'all';
        selectedBarIdx = -1;
        renderAll();
      });
    });

    containerEl.querySelectorAll('[data-l10-tmmode]').forEach((b) => {
      b.addEventListener('click', () => {
        teammateMode = b.dataset.l10Tmmode || 'all';
        selectedBarIdx = -1;
        renderAll();
      });
    });

    containerEl.querySelector('#selL10Teammate')?.addEventListener('change', async (e) => {
      const val = String(e.target.value || '');
      teammateId = val;
      teammateMode = 'all';
      teammateEventIds = null;
      if (!val) {
        teammateName = '';
        loadingTeammate = false;
        renderAll();
        return;
      }
      const tmObj = roster.find((r) => String(r.id) === val);
      teammateName = tmObj?.name || 'Compañero';
      loadingTeammate = true;
      renderAll();
      const tmLog = await fetchFullPlayerLast10(match.leaguePath, match.sport, val, tmObj || null);
      if (teammateId === val) {
        teammateEventIds = new Set((tmLog?.chronological || []).map((g) => g.eventId).filter(Boolean));
        loadingTeammate = false;
        renderAll();
      }
    });

    containerEl.querySelector('#btnL10LineDown')?.addEventListener('click', () => {
      const mObj = currentLogData?.metrics?.find((md) => md.key === activeMetricKey) || currentLogData?.metrics?.[0];
      const valsArr = (currentLogData?.chronological || []).map((g) => Number(g.metrics[mObj?.key] || 0));
      const avgV = valsArr.length ? valsArr.reduce((a, b) => a + b, 0) / valsArr.length : 1;
      const cur = customLineVal !== null ? customLineVal : Math.max(0.5, Math.floor(avgV) - 0.5);
      customLineVal = Math.max(0.5, +(cur - 1).toFixed(1));
      renderAll();
    });
    containerEl.querySelector('#btnL10LineUp')?.addEventListener('click', () => {
      const mObj = currentLogData?.metrics?.find((md) => md.key === activeMetricKey) || currentLogData?.metrics?.[0];
      const valsArr = (currentLogData?.chronological || []).map((g) => Number(g.metrics[mObj?.key] || 0));
      const avgV = valsArr.length ? valsArr.reduce((a, b) => a + b, 0) / valsArr.length : 1;
      const cur = customLineVal !== null ? customLineVal : Math.max(0.5, Math.floor(avgV) - 0.5);
      customLineVal = +(cur + 1).toFixed(1);
      renderAll();
    });
    containerEl.querySelector('#btnL10LineReset')?.addEventListener('click', () => {
      customLineVal = null;
      renderAll();
    });

    containerEl.querySelectorAll('[data-l10-bar]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedBarIdx = Number(b.dataset.l10Bar);
        renderAll();
      });
    });

    containerEl.querySelector('#btnToggleL10FullTable')?.addEventListener('click', () => {
      showFullTable = !showFullTable;
      renderAll();
    });

    containerEl.querySelectorAll('[data-tside]').forEach((b) => {
      b.addEventListener('click', () => {
        teamChartSide = b.dataset.tside;
        selectedTeamBarIdx = -1;
        renderAll();
        loadTeamBox(teamChartSide, selectedTeamBarIdx);
      });
    });

    containerEl.querySelectorAll('[data-tmet]').forEach((b) => {
      b.addEventListener('click', () => {
        teamMetricKey = b.dataset.tmet;
        renderAll();
      });
    });

    containerEl.querySelectorAll('[data-tbar]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedTeamBarIdx = Number(b.dataset.tbar);
        renderAll();
        loadTeamBox(teamChartSide, selectedTeamBarIdx);
      });
    });
  };

  // Auto-load initial player's real Last-10 gamelog immediately!
  if (roster.length && roster[selectedPlayerIdx]?.id) {
    loadPlayerLog(selectedPlayerIdx);
  } else {
    renderAll();
  }
}


// =========================================================================
// 7. V36 REAL SOCCER L10 CORNERS & CARDS BOXSCORE AGGREGATOR (ELIMINATES FLAT 73.9%)
// =========================================================================
const soccerRealCcCache = new Map();

export async function fetchSoccerMatchRealCornersCardsL10(match, deep) {
  if (!match || match.sport !== 'soccer' || !match.leaguePath || match.leaguePath === 'soccer/all') return null;
  const cacheKey = `${match.leaguePath}::${match.home?.id}::${match.away?.id}`;
  const hit = soccerRealCcCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.data;

  const hGames = (deep?.homeGames || []).filter((g) => g.eventId).slice(0, 6);
  const aGames = (deep?.awayGames || []).filter((g) => g.eventId).slice(0, 6);
  if (!hGames.length && !aGames.length) return null;

  const collectSide = async (games, teamId) => {
    const out = [];
    for (let i = 0; i < games.length; i += 3) {
      const batch = games.slice(i, i + 3);
      const res = await Promise.allSettled(
        batch.map((g) => fetchTeamGameBoxscore(match.leaguePath, g.eventId, teamId))
      );
      for (const r of res) {
        if (r.status !== 'fulfilled' || !r.value?.stats?.length) continue;
        const byKey = new Map(r.value.stats.map((s) => [String(s.key || '').toLowerCase(), s]));
        const readPair = (keys) => {
          for (const k of keys) {
            const st = byKey.get(k);
            if (!st) continue;
            const my = parseFloat(st.myVal);
            const opp = parseFloat(st.oppVal);
            if (Number.isFinite(my) && Number.isFinite(opp)) return { my, opp, tot: my + opp };
          }
          return null;
        };
        const corners = readPair(['woncorners', 'cornerkicks']);
        const yc = readPair(['yellowcards']);
        const rc = readPair(['redcards']);
        const cards = yc
          ? { my: yc.my + (rc?.my || 0), opp: yc.opp + (rc?.opp || 0), tot: yc.tot + (rc?.tot || 0) }
          : null;
        out.push({ corners, cards });
      }
    }
    return out;
  };

  const [hRows, aRows] = await Promise.all([
    collectSide(hGames, match.home.id),
    collectSide(aGames, match.away.id),
  ]);

  const hC = hRows.map((x) => x.corners).filter(Boolean);
  const aC = aRows.map((x) => x.corners).filter(Boolean);
  const allC = [...hC, ...aC];
  const hK = hRows.map((x) => x.cards).filter(Boolean);
  const aK = aRows.map((x) => x.cards).filter(Boolean);
  const allK = [...hK, ...aK];

  const avgOf = (arr, fn) => (arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0);
  const pct = (hits, n) => (n ? Math.round((hits / n) * 100) : 0);

  let cornersSummary = null;
  if (allC.length >= 4) {
    const proj =
      hC.length && aC.length
        ? +(((avgOf(hC, (x) => x.my) + avgOf(aC, (x) => x.opp)) / 2) + ((avgOf(aC, (x) => x.my) + avgOf(hC, (x) => x.opp)) / 2)).toFixed(1)
        : +avgOf(allC, (x) => x.tot).toFixed(1);
    const n = allC.length;
    const o75 = allC.filter((x) => x.tot >= 8).length;
    const o85 = allC.filter((x) => x.tot >= 9).length;
    const o95 = allC.filter((x) => x.tot >= 10).length;
    const u115 = allC.filter((x) => x.tot <= 11).length;
    cornersSummary = {
      n,
      proj,
      homeFor: +avgOf(hC, (x) => x.my).toFixed(1),
      homeAg: +avgOf(hC, (x) => x.opp).toFixed(1),
      awayFor: +avgOf(aC, (x) => x.my).toFixed(1),
      awayAg: +avgOf(aC, (x) => x.opp).toFixed(1),
      o75: { hits: o75, n, pct: pct(o75, n) },
      o85: { hits: o85, n, pct: pct(o85, n) },
      o95: { hits: o95, n, pct: pct(o95, n) },
      u115: { hits: u115, n, pct: pct(u115, n) },
    };
  }

  let cardsSummary = null;
  if (allK.length >= 4) {
    const proj =
      hK.length && aK.length
        ? +(((avgOf(hK, (x) => x.my) + avgOf(aK, (x) => x.opp)) / 2) + ((avgOf(aK, (x) => x.my) + avgOf(hK, (x) => x.opp)) / 2)).toFixed(1)
        : +avgOf(allK, (x) => x.tot).toFixed(1);
    const n = allK.length;
    const o25 = allK.filter((x) => x.tot >= 3).length;
    const o35 = allK.filter((x) => x.tot >= 4).length;
    const o45 = allK.filter((x) => x.tot >= 5).length;
    const u55 = allK.filter((x) => x.tot <= 5).length;
    cardsSummary = {
      n,
      proj,
      homeFor: +avgOf(hK, (x) => x.my).toFixed(1),
      awayFor: +avgOf(aK, (x) => x.my).toFixed(1),
      o25: { hits: o25, n, pct: pct(o25, n) },
      o35: { hits: o35, n, pct: pct(o35, n) },
      o45: { hits: o45, n, pct: pct(o45, n) },
      u55: { hits: u55, n, pct: pct(u55, n) },
      isTrap: pct(o25, n) < 60,
    };
  }

  const out = { corners: cornersSummary, cards: cardsSummary };
  soccerRealCcCache.set(cacheKey, { ts: Date.now(), data: out });
  // V37: Hydrate match.home/away realStats & statMarkets immediately so main table reflects real L10 boxscores too!
  if (cornersSummary) {
    match.home.realStats = { ...(match.home.realStats || {}), cornersPG: cornersSummary.homeFor };
    match.away.realStats = { ...(match.away.realStats || {}), cornersPG: cornersSummary.awayFor };
    const cm = match.analysis?.statMarkets?.find((x) => x.key === 'corners');
    if (cm) {
      cm.projection = `Real L10 ~${cornersSummary.proj} córners (${cornersSummary.homeFor}+${cornersSummary.awayFor})`;
      cm.probPct = cornersSummary.o75.pct;
      cm.detail = `📡 Real ESPN (${cornersSummary.n} PJ): +7.5 ${cornersSummary.o75.hits}/${cornersSummary.n}`;
    }
  }
  if (cardsSummary) {
    match.home.realStats = { ...(match.home.realStats || {}), yellowsPG: cardsSummary.homeFor };
    match.away.realStats = { ...(match.away.realStats || {}), yellowsPG: cardsSummary.awayFor };
    const km = match.analysis?.statMarkets?.find((x) => x.key === 'cards');
    if (km) {
      km.projection = `Real L10 ~${cardsSummary.proj} tarjetas (${cardsSummary.homeFor}+${cardsSummary.awayFor})`;
      km.probPct = cardsSummary.o25.pct;
      km.detail = `📡 Real ESPN (${cardsSummary.n} PJ): +2.5 ${cardsSummary.o25.hits}/${cardsSummary.n}`;
    }
  }
  return out;
}
