// SportIQ 24/7 v10 SUPER TITAN — Free Spatial (x, y) Shot Tracking & Shot-by-Shot Zone xG Engine
// Built 100% from scratch using REAL public ESPN play-by-play shot coordinates & commentary:
//  • NBA / NCAAB / NCAAW: Real (x, y) Court Shot Map (SVG) + Euclidean Zone xFG% (Rim/Paint/Mid/Corner3/Break3) + Shot Luck
//  • NHL: Real (x, y) Ice Shot Map (SVG) + Distance/Angle/ShotType Spatial xG (MoneyPuck-style) + High-Danger Slot Chances
//  • Soccer (Europe, LatAm, Saudi CR7, Africa, Asia): Real Shot-by-Shot Commentary Zone xG + Pitch Zone SVG Heatmap!

import { APP_CONFIG } from './config.js';
import { clampProb } from './math.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const spatialSummaryCache = new Map();

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchSummaryLight(leaguePath, eventId) {
  if (!leaguePath || !eventId || leaguePath === 'soccer/all') return null;
  const k = `${leaguePath}:${eventId}`;
  if (spatialSummaryCache.has(k)) return spatialSummaryCache.get(k);
  const url = `${ESPN_SITE}/${leaguePath}/summary?event=${eventId}`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('err');
    const j = await r.json();
    spatialSummaryCache.set(k, j);
    return j;
  } catch {
    if (isLocalServer()) {
      try {
        const r2 = await fetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
        if (r2.ok) {
          const j2 = await r2.json();
          spatialSummaryCache.set(k, j2);
          return j2;
        }
      } catch { /* ignore */ }
    }
    return null;
  }
}

// =========================================================================
// 1. BASKETBALL (NBA / NCAAB / NCAAW) REAL (x, y) COURT SHOT QUALITY (xFG%)
// ESPN Basket coordinates: x in [0..50] ft (width, hoop at x=25), y in [0..47] ft (hoop at y~5.25)
// =========================================================================
function analyzeBasketballSpatial(plays, homeId, awayId, homeName, awayName, sourceLabel) {
  const shots = [];
  const stats = {
    home: { att: 0, made: 0, xfgSum: 0, rim: 0, paint: 0, mid: 0, c3: 0, ab3: 0 },
    away: { att: 0, made: 0, xfgSum: 0, rim: 0, paint: 0, mid: 0, c3: 0, ab3: 0 },
  };

  for (const p of plays || []) {
    if (!p.shootingPlay || !p.coordinate) continue;
    const x = Number(p.coordinate.x);
    const y = Number(p.coordinate.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 55 || y < 0 || y > 95) continue;
    const textLow = String(p.text || '').toLowerCase();
    if (textLow.includes('free throw')) continue;

    // Normalize both halves onto a single half-court (y in 0..47)
    const hy = y > 47 ? 94 - y : y;
    const dist = Math.hypot(x - 25, hy - 5.25);
    const is3 = textLow.includes('three point') || dist >= 22.8;
    const isCorner3 = is3 && hy <= 14.5 && (x <= 5 || x >= 45);

    let zone = 'mid';
    let xfg = 0.40;
    if (isCorner3) { zone = 'c3'; xfg = 0.39; }
    else if (is3) { zone = 'ab3'; xfg = 0.35; }
    else if (dist <= 5.5) { zone = 'rim'; xfg = 0.63; }
    else if (dist <= 13.5) { zone = 'paint'; xfg = 0.44; }
    else { zone = 'mid'; xfg = 0.40; }

    const tid = String(p.team?.id || '');
    const side = tid === String(homeId) ? 'home' : tid === String(awayId) ? 'away' : null;
    if (!side) continue;

    const made = Boolean(p.scoringPlay);
    stats[side].att++;
    if (made) stats[side].made++;
    stats[side].xfgSum += xfg;
    stats[side][zone]++;

    shots.push({ x, y: hy, made, side, zone, xfg });
  }

  if (shots.length < 6) return null;

  const fmt = (s) => {
    const fgPct = s.att ? +((s.made / s.att) * 100).toFixed(1) : 0;
    const xfgPct = s.att ? +((s.xfgSum / s.att) * 100).toFixed(1) : 0;
    const paintShare = s.att ? Math.round(((s.rim + s.paint) / s.att) * 100) : 0;
    const threeShare = s.att ? Math.round(((s.c3 + s.ab3) / s.att) * 100) : 0;
    return {
      att: s.att,
      made: s.made,
      fgPct,
      xfgPct,
      luckDelta: +(fgPct - xfgPct).toFixed(1),
      paintShare,
      threeShare,
      rim: s.rim,
      c3: s.c3,
    };
  };

  const hF = fmt(stats.home);
  const aF = fmt(stats.away);

  // Build crisp Half-Court SVG Shot Chart (viewBox 0 0 300 240)
  const dotsSvg = shots
    .slice(0, 180)
    .map((s) => {
      const cx = (s.x / 50) * 280 + 10;
      const cy = Math.min(228, (s.y / 42) * 218 + 10);
      if (s.made) {
        const fill = s.side === 'home' ? '#10b981' : '#38bdf8';
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="${fill}" fill-opacity="0.88" stroke="#0b1020" stroke-width="0.8"/>`;
      }
      const stroke = s.side === 'home' ? 'rgba(248,113,113,0.72)' : 'rgba(251,191,36,0.68)';
      return `<path d="M${(cx - 2.6).toFixed(1)},${(cy - 2.6).toFixed(1)} L${(cx + 2.6).toFixed(1)},${(cy + 2.6).toFixed(1)} M${(cx + 2.6).toFixed(1)},${(cy - 2.6).toFixed(1)} L${(cx - 2.6).toFixed(1)},${(cy + 2.6).toFixed(1)}" stroke="${stroke}" stroke-width="1.3"/>`;
    })
    .join('');

  const svg = `
    <svg viewBox="0 0 300 240" class="spatial-svg">
      <rect x="10" y="10" width="280" height="220" rx="6" fill="#0c1324" stroke="rgba(148,163,184,0.35)" stroke-width="1.5"/>
      <rect x="105" y="10" width="90" height="98" fill="rgba(139,92,246,0.08)" stroke="rgba(148,163,184,0.35)" stroke-width="1.2"/>
      <circle cx="150" cy="108" r="32" fill="none" stroke="rgba(148,163,184,0.3)" stroke-width="1.1"/>
      <path d="M 32 10 L 32 76 A 128 128 0 0 0 268 76 L 268 10" fill="none" stroke="rgba(56,189,248,0.45)" stroke-width="1.4" stroke-dasharray="4 3"/>
      <circle cx="150" cy="34" r="7" fill="none" stroke="#f59e0b" stroke-width="2"/>
      ${dotsSvg}
    </svg>`;

  return {
    type: 'basketball',
    sourceLabel,
    colHomeLabel: homeName,
    colAwayLabel: awayName,
    totalShots: shots.length,
    svg,
    legend: `🟢 Acierto ${homeName} · 🔵 Acierto ${awayName} · ✕ Fallo`,
    rows: [
      { metric: 'Tiros (x, y) Analizados', home: `${hF.made}/${hF.att}`, away: `${aF.made}/${aF.att}` },
      { metric: 'FG% Real vs xFG% Calidad', home: `${hF.fgPct}% (xFG ${hF.xfgPct}%)`, away: `${aF.fgPct}% (xFG ${aF.xfgPct}%)` },
      { metric: 'Suerte de Tiro (FG% - xFG%)', home: `${hF.luckDelta >= 0 ? '+' : ''}${hF.luckDelta}%`, away: `${aF.luckDelta >= 0 ? '+' : ''}${aF.luckDelta}%` },
      { metric: '% Tiros en Pintura / Aro', home: `${hF.paintShare}% (${hF.rim} aro)`, away: `${aF.paintShare}% (${aF.rim} aro)` },
      { metric: '% Dependencia del Triple', home: `${hF.threeShare}% (${hF.c3} esq.)`, away: `${aF.threeShare}% (${aF.c3} esq.)` },
    ],
    insight:
      Math.abs(hF.luckDelta) >= 6 || Math.abs(aF.luckDelta) >= 6
        ? `📐 Alerta Regresión xFG%: ${Math.abs(hF.luckDelta) >= Math.abs(aF.luckDelta) ? homeName : awayName} presenta desviación de tiro (${Math.abs(hF.luckDelta) >= Math.abs(aF.luckDelta) ? hF.luckDelta : aF.luckDelta}% vs calidad espacial xFG%).`
        : `📐 Calidad Espacial: ${hF.xfgPct >= aF.xfgPct ? homeName : awayName} genera mejores zonas de tiro (xFG% ${Math.max(hF.xfgPct, aF.xfgPct)}% · pintura ${hF.xfgPct >= aF.xfgPct ? hF.paintShare : aF.paintShare}%).`,
  };
}

// =========================================================================
// 2. NHL REAL (x, y) ICE SHOT MAP + SPATIAL xG (MONEYPUCK-STYLE LOGISTIC MODEL)
// ESPN NHL coordinates: x in [-100..100], y in [-42.5..42.5], goals at x = ±89, y = 0
// =========================================================================
function analyzeNhlSpatial(plays, homeId, awayId, homeName, awayName, sourceLabel) {
  const shots = [];
  const stats = {
    home: { sog: 0, goals: 0, xg: 0, hd: 0 },
    away: { sog: 0, goals: 0, xg: 0, hd: 0 },
  };

  for (const p of plays || []) {
    if (!p.coordinate) continue;
    const typeLow = `${p.type?.text || ''} ${p.text || ''}`.toLowerCase();
    const isGoal = Boolean(p.scoringPlay) || /\bgoal\b/.test(typeLow);
    const isShot = isGoal || /\bshot\b|saved by|tip-in|wrist|slap|backhand/.test(typeLow);
    if (!isShot || /\bblocked\b|missed/.test(typeLow)) continue;

    const x = Number(p.coordinate.x);
    const y = Number(p.coordinate.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    const tid = String(p.team?.id || '');
    const side = tid === String(homeId) ? 'home' : tid === String(awayId) ? 'away' : null;
    if (!side) continue;

    // Distance & angle to nearest net (±89, 0)
    const ax = Math.abs(x);
    const dx = Math.max(1, 89 - ax);
    const dy = Math.abs(y);
    const dist = Math.hypot(dx, dy);
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    let typeBonus = 0;
    if (/tip-in|deflect|wrap|rebound/.test(typeLow)) typeBonus = 0.55;
    else if (/backhand/.test(typeLow)) typeBonus = 0.20;
    else if (/slap/.test(typeLow)) typeBonus = -0.25;

    // Empirical spatial logistic xG
    const logit = -0.55 - dist * 0.068 - angleDeg * 0.017 + typeBonus;
    const xg = clampProb(1 / (1 + Math.exp(-logit)), 0.015, 0.58);
    const isHighDanger = dist <= 24 && angleDeg <= 40;

    stats[side].sog++;
    if (isGoal) stats[side].goals++;
    stats[side].xg += xg;
    if (isHighDanger) stats[side].hd++;

    shots.push({ ax, y, isGoal, side, xg, isHighDanger });
  }

  if (shots.length < 6) return null;

  // Half-rink attacking zone SVG (x from 0..100 mapped to 10..290, y from -42.5..42.5 mapped to 10..190)
  const dotsSvg = shots
    .slice(0, 140)
    .map((s) => {
      const cx = (s.ax / 100) * 280 + 10;
      const cy = ((s.y + 42.5) / 85) * 180 + 10;
      const r = s.isGoal ? 5.2 : s.isHighDanger ? 3.8 : 2.8;
      const fill = s.isGoal ? '#fbbf24' : s.side === 'home' ? '#10b981' : '#38bdf8';
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" fill-opacity="${s.isGoal ? 0.98 : 0.72}" stroke="#0b1020" stroke-width="0.9"/>`;
    })
    .join('');

  const svg = `
    <svg viewBox="0 0 300 200" class="spatial-svg">
      <rect x="10" y="10" width="280" height="180" rx="22" fill="#0c1628" stroke="rgba(148,163,184,0.4)" stroke-width="1.6"/>
      <line x1="82" y1="10" x2="82" y2="190" stroke="rgba(56,189,248,0.5)" stroke-width="2"/>
      <line x1="259" y1="10" x2="259" y2="190" stroke="rgba(239,68,68,0.55)" stroke-width="1.5"/>
      <path d="M 259 84 A 16 16 0 0 0 259 116" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.4"/>
      <rect x="195" y="65" width="64" height="70" fill="rgba(245,158,11,0.08)" stroke="rgba(245,158,11,0.35)" stroke-dasharray="3 3"/>
      ${dotsSvg}
    </svg>`;

  const hXg = +stats.home.xg.toFixed(2);
  const aXg = +stats.away.xg.toFixed(2);

  return {
    type: 'nhl',
    sourceLabel,
    colHomeLabel: homeName,
    colAwayLabel: awayName,
    totalShots: shots.length,
    svg,
    legend: `🟡 Gol · 🟢 Tiro ${homeName} · 🔵 Tiro ${awayName} · Zona punteada = Alto Peligro (Slot)`,
    rows: [
      { metric: 'xG Espacial (Coordenadas Hielo)', home: `${hXg} xG`, away: `${aXg} xG` },
      { metric: 'Goles Reales vs xG (Suerte)', home: `${stats.home.goals} (${(stats.home.goals - hXg) >= 0 ? '+' : ''}${(stats.home.goals - hXg).toFixed(2)})`, away: `${stats.away.goals} (${(stats.away.goals - aXg) >= 0 ? '+' : ''}${(stats.away.goals - aXg).toFixed(2)})` },
      { metric: 'Ocasiones de Alto Peligro (Slot)', home: `${stats.home.hd} tiros`, away: `${stats.away.hd} tiros` },
      { metric: 'Tiros al Arco (x, y) Medidos', home: `${stats.home.sog}`, away: `${stats.away.sog}` },
    ],
    insight: `🏒 xG Espacial NHL: ${hXg >= aXg ? homeName : awayName} domina calidad de disparo (${Math.max(hXg, aXg)} vs ${Math.min(hXg, aXg)} xG · Slot ${hXg >= aXg ? stats.home.hd : stats.away.hd} vs ${hXg >= aXg ? stats.away.hd : stats.home.hd}).`,
  };
}

// =========================================================================
// 3. SOCCER SHOT-BY-SHOT ZONE xG ENGINE (ALL GLOBAL LEAGUES — EUROPE/LATAM/SAUDI/AFRICA/ASIA)
// =========================================================================
function analyzeSoccerShotByShot(summary, homeName, awayName, sourceLabel) {
  const items = [...(summary?.commentary || []), ...(summary?.keyEvents || [])];
  if (!items.length) return null;

  const hKey = homeName.toLowerCase().split(' ')[0];
  const aKey = awayName.toLowerCase().split(' ')[0];
  const seenClock = new Set();

  const stats = {
    home: { shots: 0, goals: 0, xg: 0, big: 0, sixYard: 0, box: 0, outside: 0 },
    away: { shots: 0, goals: 0, xg: 0, big: 0, sixYard: 0, box: 0, outside: 0 },
  };

  for (const ev of items) {
    const txt = String(ev.text || '');
    const low = txt.toLowerCase();
    const isGoal = /\bgoal!|\bgol\b|converts the penalty/.test(low);
    const isShot = isGoal || /\battempt\b|\bshot\b|\bheader\b|remate|disparo|cabezazo/.test(low);
    if (!isShot) continue;

    const dedup = `${ev.clock?.displayValue || ''}|${low.slice(0, 38)}`;
    if (seenClock.has(dedup)) continue;
    seenClock.add(dedup);

    // Identify shooting team from team name in parentheses "(Barcelona)" or team mention
    let side = null;
    const paren = low.match(/\(([^)]+)\)/);
    const targetTxt = paren ? paren[1] : low;
    if (hKey.length >= 3 && targetTxt.includes(hKey)) side = 'home';
    else if (aKey.length >= 3 && targetTxt.includes(aKey)) side = 'away';
    if (!side) continue;

    let xg = 0.09;
    let zone = 'box';
    if (/penalty/.test(low)) { xg = 0.78; zone = 'sixYard'; }
    else if (/very close range|six yard|difficult angle and close/.test(low)) { xg = 0.45; zone = 'sixYard'; }
    else if (/outside the box|more than 35|long range|fuera del/.test(low)) { xg = 0.035; zone = 'outside'; }
    else if (/free kick|tiro libre/.test(low)) { xg = 0.065; zone = 'outside'; }
    else if (/header|cabeza/.test(low)) { xg = 0.11; zone = 'box'; }
    else if (/centre of the box|center of the box/.test(low)) { xg = 0.175; zone = 'box'; }
    else if (/left side of the box|right side of the box/.test(low)) { xg = 0.095; zone = 'box'; }

    if (/blocked/.test(low)) xg *= 0.65;

    stats[side].shots++;
    if (isGoal) stats[side].goals++;
    stats[side].xg += xg;
    if (xg >= 0.25) stats[side].big++;
    stats[side][zone]++;
  }

  const totalShots = stats.home.shots + stats.away.shots;
  if (totalShots < 3) return null;

  const hXg = +stats.home.xg.toFixed(2);
  const aXg = +stats.away.xg.toFixed(2);

  // Pitch Zone SVG Heatmap comparing Shot Zones (6-yard / Penalty Box / Outside Box)
  const svg = `
    <svg viewBox="0 0 320 170" class="spatial-svg">
      <rect x="8" y="8" width="304" height="154" rx="8" fill="#0b211a" stroke="rgba(52,211,153,0.45)" stroke-width="1.5"/>
      <line x1="160" y1="8" x2="160" y2="162" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
      <circle cx="160" cy="85" r="24" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
      <!-- Left Attack Box (Away defends -> Home attacks left-to-right; draw Home zones on right half, Away on left half) -->
      <rect x="8" y="34" width="54" height="102" fill="rgba(56,189,248,${Math.min(0.45, 0.08 + stats.away.box * 0.04)})" stroke="rgba(255,255,255,0.35)"/>
      <rect x="8" y="58" width="20" height="54" fill="rgba(56,189,248,${Math.min(0.65, 0.12 + stats.away.sixYard * 0.14)})" stroke="rgba(255,255,255,0.45)"/>
      <rect x="258" y="34" width="54" height="102" fill="rgba(16,185,129,${Math.min(0.45, 0.08 + stats.home.box * 0.04)})" stroke="rgba(255,255,255,0.35)"/>
      <rect x="292" y="58" width="20" height="54" fill="rgba(16,185,129,${Math.min(0.65, 0.12 + stats.home.sixYard * 0.14)})" stroke="rgba(255,255,255,0.45)"/>
      <text x="84" y="28" fill="#7dd3fc" font-size="10" font-weight="800">${awayName.slice(0, 12)} · ${aXg} xG</text>
      <text x="84" y="43" fill="#cbd5e1" font-size="9">Área: ${stats.away.box + stats.away.sixYard} · Lejos: ${stats.away.outside}</text>
      <text x="172" y="28" fill="#34d399" font-size="10" font-weight="800">${homeName.slice(0, 12)} · ${hXg} xG</text>
      <text x="172" y="43" fill="#cbd5e1" font-size="9">Área: ${stats.home.box + stats.home.sixYard} · Lejos: ${stats.home.outside}</text>
    </svg>`;

  return {
    type: 'soccer',
    sourceLabel,
    colHomeLabel: homeName,
    colAwayLabel: awayName,
    totalShots,
    svg,
    legend: `🟢 Zonas de remate ${homeName} · 🔵 Zonas de remate ${awayName} (intensidad por volumen de peligro)`,
    rows: [
      { metric: 'xG Tiro-a-Tiro Real (Zonas)', home: `${hXg} xG`, away: `${aXg} xG` },
      { metric: 'Ocasiones Claras (≥0.25 xG)', home: `${stats.home.big}`, away: `${stats.away.big}` },
      { metric: 'Remates Área Chica / Penal', home: `${stats.home.sixYard}`, away: `${stats.away.sixYard}` },
      { metric: 'Remates Dentro del Área', home: `${stats.home.box}`, away: `${stats.away.box}` },
      { metric: 'Disparos Fuera del Área', home: `${stats.home.outside}`, away: `${stats.away.outside}` },
    ],
    insight: `⚽ xG Tiro-por-Tiro: ${hXg >= aXg ? homeName : awayName} generó mayor peligro real (${Math.max(hXg, aXg)} vs ${Math.min(hXg, aXg)} xG · ${hXg >= aXg ? stats.home.big : stats.away.big} ocasiones claras).`,
  };
}

/**
 * Main entrypoint: uses current match play-by-play when LIVE/POST,
 * OR automatically inspects the Home team's most recent completed match when PRE-MATCH!
 */
export async function buildSpatialShotAnalysis(match, summary, homeLastGames = []) {
  const sport = match.sport;
  if (!['nba', 'ncaab', 'ncaaw', 'nhl', 'soccer'].includes(sport)) return null;

  // 1) Try current match summary first (live or finished!)
  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const cur = analyzeBasketballSpatial(summary?.plays, match.home.id, match.away.id, match.home.name, match.away.name, 'Partido actual en vivo / oficial');
    if (cur) return cur;

    // Pre-match fallback: inspect Home team's latest completed match for real (x, y) shot profile!
    const lastEv = homeLastGames?.[0];
    if (lastEv?.eventId) {
      const prevSum = await fetchSummaryLight(match.leaguePath, lastEv.eventId);
      const prevRes = analyzeBasketballSpatial(prevSum?.plays, match.home.id, lastEv.oppId, match.home.name, lastEv.oppName, `Último partido oficial de ${match.home.name} vs ${lastEv.oppName} (${lastEv.date})`);
      if (prevRes) return prevRes;
    }
    return null;
  }

  if (sport === 'nhl') {
    const cur = analyzeNhlSpatial(summary?.plays, match.home.id, match.away.id, match.home.name, match.away.name, 'Partido actual en vivo / oficial');
    if (cur) return cur;

    const lastEv = homeLastGames?.[0];
    if (lastEv?.eventId) {
      const prevSum = await fetchSummaryLight(match.leaguePath, lastEv.eventId);
      const prevRes = analyzeNhlSpatial(prevSum?.plays, match.home.id, lastEv.oppId, match.home.name, lastEv.oppName, `Último partido oficial de ${match.home.name} vs ${lastEv.oppName} (${lastEv.date})`);
      if (prevRes) return prevRes;
    }
    return null;
  }

  if (sport === 'soccer') {
    const cur = analyzeSoccerShotByShot(summary, match.home.name, match.away.name, 'Crónica tiro-por-tiro oficial del partido');
    if (cur) return cur;

    const lastEv = homeLastGames?.[0];
    if (lastEv?.eventId) {
      const prevSum = await fetchSummaryLight(match.leaguePath, lastEv.eventId);
      const prevRes = analyzeSoccerShotByShot(prevSum, match.home.name, lastEv.oppName, `Último partido oficial de ${match.home.name} vs ${lastEv.oppName} (${lastEv.date})`);
      if (prevRes) return prevRes;
    }
    return null;
  }

  return null;
}
