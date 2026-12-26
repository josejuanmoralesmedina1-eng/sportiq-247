// SportIQ 24/7 v4 — Deep 10-Game Quant Matrix, Official Info, Commentators/Analysts & Refined AI Verdict Engine

import { APP_CONFIG, americanToDecimal, getTier } from './config.js';
import {
  bayesianLogitFuse,
  dixonColesSoccerMatrix,
  pointsOverProb,
  tennisMarkovModel,
  computeEVandKelly,
  normalizeSearchText,
} from './math.js';
import {
  computeEfficiencyMetrics,
  analyzeTeamRegression,
  runMonteCarloMatch,
  computeAtmosphericPhysics,
  computeBiomechanicalProfile,
  buildTacticalDecisions,
} from './physics.js';
import { computeOmnisportIntelligence } from './intelligence.js';
import { analyzeMatchPlayerProps } from './props.js';
import { runDeepMatchSimulation10k } from './simulator.js';
import { buildSpatialShotAnalysis } from './spatial.js';
import { fetchMatchWeather } from './weather.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const ESPN_V2 = 'https://site.api.espn.com/apis/v2/sports';

const standingsCache = new Map();
const teamScheduleCache = new Map();
const teamStatsCache = new Map();
const deepResultCache = new Map();
const bbcFeedCache = new Map();
let drafteaNewsCache = null;

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchJsonSmart(url, useProxyFirst = false, timeoutMs = 11000, softFail = false) {
  const tryUrl = async (u) => {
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

  // For optional enrichment endpoints on Vercel, route through /api/espn?soft=1 so upstream 404/500 NEVER logs browser CORS/red errors!
  if (softFail && isVercelHttps && /^https:\/\/site(\.web)?\.api\.espn\.com\//.test(url)) {
    const d = await tryUrl(`/api/espn?soft=1&url=${encodeURIComponent(url)}`);
    if (d && d.ok === false && d.upstreamStatus) return null;
    return d;
  }

  const proxied = APP_CONFIG.proxyBase + encodeURIComponent(url);
  if (useProxyFirst && isLocalServer()) {
    try { return await tryUrl(proxied); } catch { /* fallback */ }
  }
  try {
    return await tryUrl(url);
  } catch (err) {
    if (isLocalServer()) {
      return await tryUrl(proxied);
    }
    if (isVercelHttps && /^https:\/\/site(\.web)?\.api\.espn\.com\//.test(url)) {
      const d = await tryUrl(`/api/espn?${softFail ? 'soft=1&' : ''}url=${encodeURIComponent(url)}`);
      if (softFail && d && d.ok === false && d.upstreamStatus) return null;
      return d;
    }
    throw err;
  }
}

const UNSUPPORTED_ESPN_TEAM_PATHS = /(?:winter-league|caribbean-series|college-baseball|rugby\/|volleyball\/|lacrosse\/|euroleague\/|soccer\/all|football\/cfl|football\/ufl|basketball\/fiba)/i;

async function fetchTextProxied(url, timeoutMs = 10000) {
  if (!isLocalServer()) return null; // Avoid brittle third-party allorigins.win CORS blocks on public HTTPS
  const target = `${APP_CONFIG.proxyBase}${encodeURIComponent(url)}&format=text`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(target, { signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// =========================================================================
// 0. OPTIONAL NEWS HELPER (DISABLED — STANDALONE MODE)
// =========================================================================
export async function fetchDrafteaOfficialUpdates() {
  drafteaNewsCache = { ts: Date.now(), items: [] };
  return [];
}

// =========================================================================
// 1. FETCH TEAM LAST 10 COMPLETED GAMES
// =========================================================================
async function fetchTeamLast10(leaguePath, teamId) {
  if (!teamId || UNSUPPORTED_ESPN_TEAM_PATHS.test(leaguePath || '')) return [];
  const key = `${leaguePath}:${teamId}`;
  if (teamScheduleCache.has(key)) return teamScheduleCache.get(key);

  try {
    const data = await fetchJsonSmart(`${ESPN_SITE}/${leaguePath}/teams/${teamId}/schedule`, false, 9500, true);
    if (!data) return [];
    const events = data.events || [];
    const played = [];

    for (const ev of events) {
      const comp = ev.competitions?.[0];
      if (!comp) continue;
      if (comp.status?.type?.state !== 'post') continue;

      const comps = comp.competitors || [];
      const me = comps.find((c) => String(c.id || c.team?.id) === String(teamId));
      const opp = comps.find((c) => String(c.id || c.team?.id) !== String(teamId));
      if (!me || !opp) continue;

      const myScore = parseInt(me.score?.displayValue ?? me.score?.value ?? me.score, 10);
      const oppScore = parseInt(opp.score?.displayValue ?? opp.score?.value ?? opp.score, 10);
      if (Number.isNaN(myScore) || Number.isNaN(oppScore)) continue;

      const result = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
      played.push({
        eventId: String(ev.id || ''),
        dateISO: comp.date || ev.date,
        date: (comp.date || ev.date || '').slice(0, 10),
        isHome: me.homeAway === 'home',
        oppId: String(opp.id || opp.team?.id || ''),
        oppName: opp.team?.shortDisplayName || opp.team?.displayName || 'Rival',
        oppAbbr: opp.team?.abbreviation || '',
        myScore,
        oppScore,
        totalScore: myScore + oppScore,
        result,
        scoreStr: `${myScore}-${oppScore}`,
      });
    }

    played.sort((a, b) => new Date(b.dateISO) - new Date(a.dateISO));
    const last10 = played.slice(0, 10);
    teamScheduleCache.set(key, last10);
    return last10;
  } catch {
    return [];
  }
}

// =========================================================================
// 2. FETCH TEAM SEASON STATISTICS
// =========================================================================
async function fetchTeamSeasonStats(leaguePath, teamId) {
  if (!teamId || UNSUPPORTED_ESPN_TEAM_PATHS.test(leaguePath || '')) return {};
  const key = `${leaguePath}:${teamId}`;
  if (teamStatsCache.has(key)) return teamStatsCache.get(key);

  const flat = {};
  try {
    const data = await fetchJsonSmart(`${ESPN_SITE}/${leaguePath}/teams/${teamId}/statistics`, false, 9500, true);
    if (!data) { teamStatsCache.set(key, flat); return flat; }
    const walk = (node) => {
      if (!node) return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (typeof node === 'object') {
        if (node.name && (node.value !== undefined || node.displayValue !== undefined)) {
          const k = String(node.name).toLowerCase();
          flat[k] = {
            name: node.name,
            label: node.displayName || node.shortDisplayName || node.name,
            value: typeof node.value === 'number' ? node.value : parseFloat(node.displayValue),
            display: node.displayValue ?? String(node.value),
            perGame: node.perGameValue ?? null,
          };
        }
        if (node.stats) walk(node.stats);
        if (node.categories) walk(node.categories);
        if (node.splits) walk(node.splits);
        if (node.results) walk(node.results);
      }
    };
    walk(data);
  } catch {
    // Non-fatal
  }
  teamStatsCache.set(key, flat);
  return flat;
}

// =========================================================================
// 3. FETCH LEAGUE STANDINGS
// =========================================================================
async function fetchLeagueStandings(leaguePath) {
  if (!leaguePath || UNSUPPORTED_ESPN_TEAM_PATHS.test(leaguePath)) return new Map();
  if (standingsCache.has(leaguePath)) return standingsCache.get(leaguePath);
  const map = new Map();

  try {
    const data = await fetchJsonSmart(`${ESPN_V2}/${leaguePath}/standings`, false, 9500, true);
    if (!data) { standingsCache.set(leaguePath, map); return map; }
    const groups = data.children || [data];
    for (const g of groups) {
      const entries = g.standings?.entries || [];
      const totalTeams = entries.length || 20;
      entries.forEach((entry, idx) => {
        const tid = String(entry.team?.id || '');
        if (!tid) return;
        const stat = (name) => {
          const s = (entry.stats || []).find((x) => x.name === name || x.type === name);
          return s ? (s.displayValue ?? s.value) : null;
        };
        const rankNum = parseInt(stat('rank') || stat('playoffSeed') || (idx + 1), 10);
        map.set(tid, {
          rank: Number.isNaN(rankNum) ? idx + 1 : rankNum,
          totalTeams,
          groupName: g.name || g.shortName || '',
          points: stat('points'),
          gamesPlayed: stat('gamesPlayed'),
          wins: stat('wins'),
          losses: stat('losses'),
          ties: stat('ties'),
          gf: stat('pointsFor'),
          ga: stat('pointsAgainst'),
          diff: stat('pointDifferential'),
          streak: stat('streak'),
          homeRec: stat('Home'),
          awayRec: stat('Road') || stat('Away'),
          last10: stat('Last Ten Games'),
        });
      });
    }
  } catch {
    // Ignore
  }

  standingsCache.set(leaguePath, map);
  return map;
}

// =========================================================================
// 4. AGGREGATE LAST-10 METRICS, RECENCY-WEIGHTED AVERAGES & SHARED OPPONENTS
// =========================================================================
function summarizeLast10(games, wantHome, sport) {
  if (!games || !games.length) return null;
  const n = games.length;
  let w = 0, d = 0, l = 0;
  let gf = 0, ga = 0;
  let wGF = 0, wGA = 0, wSum = 0;
  let o15 = 0, o25 = 0, o35 = 0, zeroZero = 0, btts = 0, cs = 0, failedScore = 0;
  let splitW = 0, splitD = 0, splitL = 0, splitN = 0, splitGF = 0, splitGA = 0;

  games.forEach((g, idx) => {
    // Exponential recency weight: newest game (idx 0) = 1.0, 10th game = 0.45
    const recW = Math.exp(-idx * 0.085);
    wSum += recW;
    wGF += g.myScore * recW;
    wGA += g.oppScore * recW;

    if (g.result === 'W') w++;
    else if (g.result === 'D') d++;
    else l++;

    gf += g.myScore;
    ga += g.oppScore;

    if (g.totalScore >= 2) o15++;
    if (g.totalScore >= 3) o25++;
    if (g.totalScore >= 4) o35++;
    if (g.myScore === 0 && g.oppScore === 0) zeroZero++;
    if (g.myScore > 0 && g.oppScore > 0) btts++;
    if (g.oppScore === 0) cs++;
    if (g.myScore === 0) failedScore++;

    if (g.isHome === wantHome) {
      splitN++;
      splitGF += g.myScore;
      splitGA += g.oppScore;
      if (g.result === 'W') splitW++;
      else if (g.result === 'D') splitD++;
      else splitL++;
    }
  });

  let streakChar = games[0].result;
  let streakCnt = 0;
  for (const g of games) {
    if (g.result === streakChar) streakCnt++;
    else break;
  }
  const streakLabel =
    streakChar === 'W'
      ? `🔥 ${streakCnt} victoria(s) seguida(s)`
      : streakChar === 'L'
      ? `❄️ ${streakCnt} derrota(s) seguida(s)`
      : `➖ ${streakCnt} empate(s) seguido(s)`;

  const lastMs = new Date(games[0].dateISO).getTime();
  const daysRest = Number.isFinite(lastMs) ? Math.max(0, Math.round((Date.now() - lastMs) / 86400000)) : null;

  return {
    n,
    w, d, l,
    winRate: (w + d * 0.38) / n,
    recordStr: sport === 'soccer' ? `${w}G-${d}E-${l}P` : `${w}G-${l}P`,
    avgGF: +(gf / n).toFixed(2),
    avgGA: +(ga / n).toFixed(2),
    weightedGF: +(wGF / wSum).toFixed(2),
    weightedGA: +(wGA / wSum).toFixed(2),
    avgTotal: +((gf + ga) / n).toFixed(2),
    o15Pct: Math.round((o15 / n) * 100),
    o25Pct: Math.round((o25 / n) * 100),
    o35Pct: Math.round((o35 / n) * 100),
    zeroZeroPct: Math.round((zeroZero / n) * 100),
    bttsPct: Math.round((btts / n) * 100),
    cleanSheetPct: Math.round((cs / n) * 100),
    failedScorePct: Math.round((failedScore / n) * 100),
    splitN,
    splitLabel: wantHome ? 'Solo Local' : 'Solo Visitante',
    splitStr: splitN ? (sport === 'soccer' ? `${splitW}G-${splitD}E-${splitL}P` : `${splitW}G-${splitL}P`) : 'Sin datos',
    splitAvgGF: splitN ? +(splitGF / splitN).toFixed(2) : null,
    splitAvgGA: splitN ? +(splitGA / splitN).toFixed(2) : null,
    streakLabel,
    daysRest,
  };
}

function findSharedOpponents(homeGames, awayGames) {
  const shared = [];
  const seen = new Set();
  for (const hg of homeGames) {
    const matchAway = awayGames.find(
      (ag) => (hg.oppId && ag.oppId === hg.oppId) || (hg.oppName && ag.oppName.toLowerCase() === hg.oppName.toLowerCase())
    );
    if (matchAway && !seen.has(hg.oppName.toLowerCase())) {
      seen.add(hg.oppName.toLowerCase());
      shared.push({
        opponent: hg.oppName,
        homeResult: `${hg.scoreStr} (${hg.result === 'W' ? 'Ganó' : hg.result === 'L' ? 'Perdió' : 'Empató'} ${hg.isHome ? 'Loc' : 'Vis'})`,
        awayResult: `${matchAway.scoreStr} (${matchAway.result === 'W' ? 'Ganó' : matchAway.result === 'L' ? 'Perdió' : 'Empató'} ${matchAway.isHome ? 'Loc' : 'Vis'})`,
        homeDate: hg.date,
        awayDate: matchAway.date,
      });
    }
  }
  return shared;
}

// =========================================================================
// 5. MOTIVATION & TACTICAL CLASH ANALYZER
// =========================================================================
function evaluateMotivation(standing, leagueId, teamName) {
  if (leagueId.includes('cup') || leagueId.includes('copa')) {
    return {
      level: 'Eliminatoria Directa (Copa)',
      text: `${teamName} juega a partido único: alta motivación de avanzar, pero riesgo de rotar titulares si viene de calendario apretado.`,
      convienePerder: 'No les conviene perder, pero equipos grandes suelen dosificar titulares si tienen liga importante en 3 días.',
    };
  }
  if (!standing) {
    return {
      level: 'Temporada Regular',
      text: `${teamName} disputa puntos oficiales de competencia.`,
      convienePerder: 'Sin señales de relajación o tanking.',
    };
  }
  const { rank, totalTeams } = standing;
  const pct = rank / Math.max(1, totalTeams);

  if (rank <= 3) {
    return {
      level: `🏆 Pelea Título / Liderato (#${rank} de ${totalTeams})`,
      text: `${teamName} pelea en la cima de la tabla: sale con máxima intensidad y cero concesiones.`,
      convienePerder: 'NO les conviene ceder puntos — cero margen de error.',
    };
  }
  if (pct <= 0.35) {
    return {
      level: `🔥 Zona de Clasificación / Playoffs (#${rank} de ${totalTeams})`,
      text: `${teamName} defiende puesto directo de clasificación/torneo internacional.`,
      convienePerder: 'Alta necesidad de sumar para asegurar posición.',
    };
  }
  if (pct >= 0.80) {
    return {
      level: `🆘 Urgencia / Fondo de Tabla (#${rank} de ${totalTeams})`,
      text: `${teamName} pelea por salir del fondo o evitar descenso: suele jugar muy físico y cerrado.`,
      convienePerder: 'En fútbol luchan a muerte; en NBA/NHL los coleros a veces priorizan jóvenes/descanso.',
    };
  }
  return {
    level: `⚖️ Media Tabla (#${rank} de ${totalTeams})`,
    text: `${teamName} está en zona intermedia buscando engancharse a playoffs.`,
    convienePerder: 'Motivación estándar — revisar si guarda piezas para el siguiente partido.',
  };
}

function buildTacticalClash(match, h10, a10, hStats, aStats) {
  const sport = match.sport;
  const bullets = [];

  if (sport === 'soccer' && h10 && a10) {
    const hStyle = h10.weightedGF >= 1.9 ? 'Ofensivo / Alta pegada' : h10.weightedGA <= 0.9 ? 'Sólido defensivamente / Control' : 'Equilibrado';
    const aStyle = a10.weightedGF >= 1.9 ? 'Ofensivo / Vertical' : a10.weightedGA <= 0.9 ? 'Bloque bajo / Ordenado' : 'Competitivo de transición';

    bullets.push(`🎯 **Modo de juego ${match.home.name}:** ${hStyle} (${h10.weightedGF} goles/pj ponderados, ${h10.weightedGA} recibidos).`);
    bullets.push(`🎯 **Modo de juego ${match.away.name}:** ${aStyle} (${a10.weightedGF} goles/pj ponderados, ${a10.weightedGA} recibidos).`);

    if (h10.weightedGF >= 1.8 && a10.weightedGA >= 1.4) {
      bullets.push(`⚔️ **Reacción del rival:** ${match.away.name} sufre atrás (${a10.weightedGA} goles en contra) ante ataques fuertes → alta probabilidad de goles del local y ↑ 1.5 / ↑ 2.5.`);
    } else if (h10.weightedGA <= 0.9 && a10.weightedGA <= 1.0) {
      bullets.push(`⚔️ **Reacción del rival:** Choque de defensas muy cerradas → partido trabado de pocas llegadas, peligro para Overs altos y Ambos Anotan.`);
    } else {
      bullets.push(`⚔️ **Reacción del rival:** Ambos conceden espacios (${h10.weightedGA} y ${a10.weightedGA} goles recibidos) → ritmo abierto con opciones en ambas áreas.`);
    }
  } else if ((sport === 'nba' || sport === 'ncaab') && h10 && a10) {
    const projTotal = +((h10.weightedGF + a10.weightedGA + a10.weightedGF + h10.weightedGA) / 2).toFixed(1);
    const paceLabel =
      (sport === 'nba' && projTotal >= 232) || (sport === 'ncaab' && projTotal >= 152)
        ? 'Ritmo ALTO (transición rápida y muchos tiros)'
        : (sport === 'nba' && projTotal <= 216) || (sport === 'ncaab' && projTotal <= 134)
        ? 'Ritmo LENTO (media cancha y defensa física)'
        : 'Ritmo MEDIO equilibrado';

    bullets.push(`🏀 **Choque de ritmos:** ${paceLabel} — proyección ponderada (10 PJ): **~${projTotal} pts totales**.`);
    bullets.push(`🏠 **${match.home.name} (10 PJ):** anota ${h10.weightedGF} pts / recibe ${h10.weightedGA} pts (${h10.splitLabel}: ${h10.splitStr}).`);
    bullets.push(`✈️ **${match.away.name} (10 PJ):** anota ${a10.weightedGF} pts / recibe ${a10.weightedGA} pts (${a10.splitLabel}: ${a10.splitStr}).`);

    const h3p = hStats['threepointfieldgoalpct']?.display || hStats['threepointpct']?.display;
    const a3p = aStats['threepointfieldgoalpct']?.display || aStats['threepointpct']?.display;
    if (h3p || a3p) {
      bullets.push(`🎯 **Efectividad de triple (3P%):** ${match.home.name} ${h3p || 'N/D'} vs ${match.away.name} ${a3p || 'N/D'}.`);
    }
  } else {
    bullets.push(`⚔️ Análisis táctico calibrado con superficie (${match.surface || 'oficial'}), localía y modelo cuantitativo v4.`);
  }

  return bullets;
}

// =========================================================================
// 6. FULL QUANTITATIVE MARKETS TABLE (DIXON-COLES POISSON, NORMAL CDF, MARKOV)
// =========================================================================
function buildMarketsTable(match, h10, a10, hStats, aStats) {
  const sport = match.sport;
  const rows = [];
  let refinedPoisson = null;

  const gpH = Math.max(1, hStats['appearances']?.value || hStats['gamesplayed']?.value || h10?.n || 10);
  const gpA = Math.max(1, aStats['appearances']?.value || aStats['gamesplayed']?.value || a10?.n || 10);
  const perGame = (statsObj, keys, gp) => {
    for (const k of keys) {
      const s = statsObj[k];
      if (!s) continue;
      if (typeof s.perGame === 'number' && !Number.isNaN(s.perGame)) return +s.perGame.toFixed(2);
      if (typeof s.value === 'number' && !Number.isNaN(s.value)) {
        return s.value > 25 && gp > 1 ? +(s.value / gp).toFixed(2) : +s.value.toFixed(2);
      }
    }
    return null;
  };

  if (sport === 'soccer') {
    // Combine recency-weighted 10-game averages + Home/Away split when sample >= 3
    const hGF = h10
      ? h10.splitN >= 3 && h10.splitAvgGF !== null
        ? +(h10.weightedGF * 0.6 + h10.splitAvgGF * 0.4).toFixed(2)
        : h10.weightedGF
      : 1.4;
    const hGA = h10
      ? h10.splitN >= 3 && h10.splitAvgGA !== null
        ? +(h10.weightedGA * 0.6 + h10.splitAvgGA * 0.4).toFixed(2)
        : h10.weightedGA
      : 1.2;
    const aGF = a10
      ? a10.splitN >= 3 && a10.splitAvgGF !== null
        ? +(a10.weightedGF * 0.6 + a10.splitAvgGF * 0.4).toFixed(2)
        : a10.weightedGF
      : 1.2;
    const aGA = a10
      ? a10.splitN >= 3 && a10.splitAvgGA !== null
        ? +(a10.weightedGA * 0.6 + a10.splitAvgGA * 0.4).toFixed(2)
        : a10.weightedGA
      : 1.3;

    const lambdaHome = +((hGF + aGA) / 2).toFixed(2);
    const lambdaAway = +((aGF + hGA) / 2).toFixed(2);
    refinedPoisson = dixonColesSoccerMatrix(lambdaHome, lambdaAway);

    rows.push({
      market: '⚽ Goles Estimados del Partido',
      homeVal: `λ ${lambdaHome} (${hGF} fav / ${hGA} con)`,
      awayVal: `λ ${lambdaAway} (${aGF} fav / ${aGA} con)`,
      projection: `~${refinedPoisson.expectedTotal} goles · Top: ${refinedPoisson.topScores.map((s) => `${s.score} (${s.pct}%)`).join(', ')}`,
      signal: refinedPoisson.over15Pct >= 75 ? `✅ ↑ 1.5 Goles (${refinedPoisson.over15Pct}%)` : `⚠️ Partido cerrado (↑1.5: ${refinedPoisson.over15Pct}%)`,
    });
    rows.push({
      market: '🛡️ Doble Oportunidad (1X / X2)',
      homeVal: `1X: ${refinedPoisson.doubleChance1XPct}%`,
      awayVal: `X2: ${refinedPoisson.doubleChanceX2Pct}%`,
      projection: `Empate exacto: ${refinedPoisson.drawPct}%`,
      signal:
        Math.max(refinedPoisson.doubleChance1XPct, refinedPoisson.doubleChanceX2Pct) >= 78
          ? `✅ Muy seguro ${refinedPoisson.doubleChance1XPct >= refinedPoisson.doubleChanceX2Pct ? '1X' : 'X2'}`
          : '⚖️ Partido abierto',
    });
    rows.push({
      market: '🔥 Más de 2.5 Goles (↑ 2.5)',
      homeVal: h10 ? `${h10.o25Pct}% en 10 PJ` : 'N/D',
      awayVal: a10 ? `${a10.o25Pct}% en 10 PJ` : 'N/D',
      projection: `${refinedPoisson.over25Pct}% est. (↓2.5: ${refinedPoisson.under25Pct}%)`,
      signal: refinedPoisson.over25Pct >= 62 ? '✅ Tendencia ↑ 2.5' : refinedPoisson.under25Pct >= 60 ? '🛡️ Tendencia ↓ 2.5' : '⚖️ Mixto',
    });
    rows.push({
      market: '🤝 Ambos Anotan (BTTS)',
      homeVal: h10 ? `${h10.bttsPct}% (Portería 0: ${h10.cleanSheetPct}%)` : 'N/D',
      awayVal: a10 ? `${a10.bttsPct}% (Sin gol: ${a10.failedScorePct}%)` : 'N/D',
      projection: `${refinedPoisson.bttsPct}% est.`,
      signal: refinedPoisson.bttsPct >= 63 ? '🟢 Tendencia SÍ' : refinedPoisson.bttsPct <= 42 ? '🛡️ Tendencia NO' : '⚠️ Volado (evitar)',
    });
    rows.push({
      market: '🧊 Riesgo de 0–0 exacto',
      homeVal: h10 ? `${h10.zeroZeroPct}% en 10 PJ` : 'N/D',
      awayVal: a10 ? `${a10.zeroZeroPct}% en 10 PJ` : 'N/D',
      projection: `${refinedPoisson.zeroZeroPct}% est.`,
      signal: refinedPoisson.zeroZeroPct <= 9 ? `✅ Muy bajo (↑ 0.5 al ${refinedPoisson.over05Pct}%)` : '⚠️ Ojo: partido cerrado',
    });

    const hCorners = perGame(hStats, ['woncorners', 'corners', 'cornerkicks'], gpH);
    const aCorners = perGame(aStats, ['woncorners', 'corners', 'cornerkicks'], gpA);
    const hShots = perGame(hStats, ['totalshots', 'shots'], gpH);
    const aShots = perGame(aStats, ['totalshots', 'shots'], gpA);
    const estCorners =
      hCorners && aCorners
        ? +(hCorners + aCorners).toFixed(1)
        : hShots && aShots
        ? +((hShots + aShots) * 0.38).toFixed(1)
        : +(8.2 + Math.min(3.2, refinedPoisson.expectedTotal * 0.65)).toFixed(1);

    rows.push({
      market: '🚩 Tiros de Esquina (90\')',
      homeVal: hCorners ? `${hCorners}/pj reales` : hShots ? `~${(hShots * 0.38).toFixed(1)} (por tiros)` : 'Estimado',
      awayVal: aCorners ? `${aCorners}/pj reales` : aShots ? `~${(aShots * 0.38).toFixed(1)} (por tiros)` : 'Estimado',
      projection: `~${estCorners} córners totales`,
      signal: estCorners >= 10.2 ? '🟢 Bajar línea a ↑ 7.5 / ↑ 8.5' : estCorners <= 8.4 ? '🛡️ Evitar Over córners' : '⚖️ Solo línea baja ↑ 7.5',
    });

    const hYellow = perGame(hStats, ['yellowcards'], gpH);
    const aYellow = perGame(aStats, ['yellowcards'], gpA);
    const hFouls = perGame(hStats, ['foulscommitted'], gpH);
    const aFouls = perGame(aStats, ['foulscommitted'], gpA);
    const estCards = hYellow && aYellow ? +(hYellow + aYellow).toFixed(1) : hFouls && aFouls ? +((hFouls + aFouls) * 0.19).toFixed(1) : 4.1;

    rows.push({
      market: '🟨 Tarjetas Amarillas (90\')',
      homeVal: hYellow ? `${hYellow}/pj (${hFouls ?? '?'} faltas)` : hFouls ? `${hFouls} faltas/pj` : 'Promedio liga',
      awayVal: aYellow ? `${aYellow}/pj (${aFouls ?? '?'} faltas)` : aFouls ? `${aFouls} faltas/pj` : 'Promedio liga',
      projection: `~${estCards} tarjetas estimadas`,
      signal: estCards >= 4.6 ? '🟡 Tendencia ↑ 3.5 tarjetas' : '⚠️ Cuidado con líneas ↑ 3.5/4.5',
    });

    const hSot = perGame(hStats, ['shotsontarget'], gpH);
    const aSot = perGame(aStats, ['shotsontarget'], gpA);
    rows.push({
      market: '🎯 Tiros / Al Arco',
      homeVal: hShots ? `${hShots} tiros (${hSot ?? '?'} arco)` : 'Ver resumen en vivo',
      awayVal: aShots ? `${aShots} tiros (${aSot ?? '?'} arco)` : 'Ver resumen en vivo',
      projection: hShots && aShots ? `~${(hShots + aShots).toFixed(1)} tiros totales` : 'Según ritmo',
      signal: hSot && aSot && hSot + aSot >= 9 ? '🔥 Alto volumen de remates' : '📊 Estándar',
    });
  } else if (sport === 'nba' || sport === 'ncaab' || sport === 'nfl') {
    const estHome = h10 && a10 ? +((h10.weightedGF + a10.weightedGA) / 2).toFixed(1) : null;
    const estAway = h10 && a10 ? +((a10.weightedGF + h10.weightedGA) / 2).toFixed(1) : null;
    const estTotal = estHome && estAway ? +(estHome + estAway).toFixed(1) : match.odds.overUnder;
    const mktOU = match.odds.overUnder;
    const pOver = estTotal && mktOU ? pointsOverProb(estTotal, mktOU, sport) : null;

    rows.push({
      market: sport === 'nfl' ? '🏈 Puntos Totales (Distribución Normal)' : '🏀 Puntos Totales (Distribución Normal)',
      homeVal: h10 ? `${h10.weightedGF} anot. / ${h10.weightedGA} perm.` : 'N/D',
      awayVal: a10 ? `${a10.weightedGF} anot. / ${a10.weightedGA} perm.` : 'N/D',
      projection: estTotal ? `~${estTotal} pts (${estHome ?? '?'} - ${estAway ?? '?'})` : 'N/D',
      signal:
        pOver !== null
          ? pOver >= 58
            ? `🟢 OVER ${mktOU} (${pOver}% Normal CDF)`
            : pOver <= 42
            ? `🔵 UNDER ${mktOU} (${+(100 - pOver).toFixed(1)}% Normal CDF)`
            : `⚖️ Pegado a línea ${mktOU} (Over ${pOver}%)`
          : '📊 Comparar vs línea actual',
    });

    if (sport === 'nba' || sport === 'ncaab') {
      const addStatRow = (label, keys, unit = '') => {
        const hv = perGame(hStats, keys, gpH);
        const av = perGame(aStats, keys, gpA);
        if (hv !== null || av !== null) {
          rows.push({
            market: label,
            homeVal: hv !== null ? `${hv}${unit}` : 'N/D',
            awayVal: av !== null ? `${av}${unit}` : 'N/D',
            projection: hv !== null && av !== null ? `Suma: ${(hv + av).toFixed(1)}${unit}` : '-',
            signal: hv !== null && av !== null ? (hv > av ? `⬆️ Ventaja ${match.home.name}` : `⬆️ Ventaja ${match.away.name}`) : '-',
          });
        }
      };
      addStatRow('🎯 Tiros de Campo (FG%)', ['fieldgoalpct', 'avgfieldgoalpct'], '%');
      addStatRow('🏹 Triples (3P%)', ['threepointfieldgoalpct', 'threepointpct'], '%');
      addStatRow('🧱 Rebotes por Partido', ['avgrebounds', 'rebounds', 'totalrebounds']);
      addStatRow('🤝 Asistencias por Partido', ['avgassists', 'assists']);
      addStatRow('🚨 Pérdidas (Turnovers)', ['avgturnovers', 'turnovers']);
      addStatRow('✋ Tiros Libres (FT%)', ['freethrowpct'], '%');
    }
  } else if (sport === 'tennis') {
    const mk = match.analysis.tennisMarkov || tennisMarkovModel(match.analysis.probPct, match.surface, match.venue.indoor);
    rows.push({
      market: '🎾 Juegos Totales (Cadena de Markov)',
      homeVal: match.home.rank ? `Rank #${match.home.rank}` : 'Sin Top 200',
      awayVal: match.away.rank ? `Rank #${match.away.rank}` : 'Sin Top 200',
      projection: `~${mk.expectedGames} juegos · 2-0 Favorito: ${mk.fav20Pct}% · 3 Sets: ${mk.threeSetsPct}%`,
      signal:
        mk.under215Pct >= 70
          ? `✅ ↓ 21.5 (${mk.under215Pct}%) / ↓ 22.5 (${mk.under225Pct}%)`
          : mk.over195Pct >= 72
          ? `🟡 ↑ 19.5 (${mk.over195Pct}%)`
          : '📌 Preferir solo Ganador',
    });
    rows.push({
      market: '🏟️ Superficie & Condiciones',
      homeVal: match.surface || 'Dura',
      awayVal: match.venue.indoor ? 'Indoor (Techado)' : 'Outdoor (Aire libre)',
      projection: `Prob. ganar 1er set favorito: ${mk.setWinPct}%`,
      signal: match.venue.indoor ? '💎 Ideal para favoritos' : '⚠️ Revisar clima/viento',
    });
  } else if (h10 && a10) {
    const estTotal = +((h10.weightedGF + a10.weightedGA + a10.weightedGF + h10.weightedGA) / 2).toFixed(1);
    rows.push({
      market: sport === 'nhl' ? '🏒 Goles Totales (10 PJ)' : '⚾ Carreras Totales (10 PJ)',
      homeVal: `${h10.weightedGF} a favor / ${h10.weightedGA} contra`,
      awayVal: `${a10.weightedGF} a favor / ${a10.weightedGA} contra`,
      projection: `~${estTotal} totales (Línea: ${match.odds.overUnder ?? 'N/D'})`,
      signal: sport === 'nhl' ? '⚠️ Alta varianza porteros' : '📊 Comparar vs línea actual',
    });
  }

  return { rows, refinedPoisson };
}

// =========================================================================
// 7. OFFICIAL NEWS + COMMENTATORS/ANALYSTS + COMMUNITY + NLP THERMOMETER
// =========================================================================
const ALERT_KEYWORDS = [
  { re: /\b(injur|lesi[oó]n|ruled out|baja|herido|desgarro|out for|sidelined|miss|no juega|ausente|parte m[eé]dico|doubtful|questionable)\b/i, tag: '🏥 Baja/Lesión', type: 'injury' },
  { re: /\b(rotat|rotaci[oó]n|rest|descanso|suplentes|b-team|reserves|bench|dosific|alternativo)\b/i, tag: '🔄 Rotación', type: 'rotation' },
  { re: /\b(upset|sorpresa|trap|trampa|underdog|campanada|crisis|pol[eé]mica|vestidor)\b/i, tag: '⚠️ Alerta Sorpresa', type: 'upset' },
  { re: /\b(return|regresa|available|recuperado|fit|starter|titular|convocado|confirmado)\b/i, tag: '✅ Regreso/Titular', type: 'return' },
  { re: /\b(rain|lluvia|wind|viento|snow|nieve|altitude|altura|weather|clima|tormenta)\b/i, tag: '🌧️ Clima', type: 'weather' },
  { re: /\b(comentarista|analista|opini[oó]n|cr[oó]nica|pron[oó]stico|previa|expert|analyst|picks|breakdown|t[aá]ctic)\b/i, tag: '🎙️ Análisis Experto', type: 'analyst' },
];

function detectBuzzTags(text) {
  const tags = [];
  const types = new Set();
  for (const kw of ALERT_KEYWORDS) {
    if (kw.re.test(text)) {
      tags.push(kw.tag);
      types.add(kw.type);
    }
  }
  return { tags, types };
}

function parseGoogleRssItems(xmlStr, defaultSource, limit = 6) {
  const out = [];
  if (!xmlStr) return out;
  try {
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
    for (const it of Array.from(doc.querySelectorAll('item')).slice(0, limit)) {
      const title = it.querySelector('title')?.textContent?.trim() || '';
      const link = it.querySelector('link')?.textContent?.trim() || '';
      const pubDate = it.querySelector('pubDate')?.textContent?.trim() || '';
      const source = it.querySelector('source')?.textContent?.trim() || defaultSource;
      if (!title) continue;
      const { tags, types } = detectBuzzTags(title);
      out.push({
        title,
        link,
        source,
        date: pubDate ? new Date(pubDate).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '',
        tags,
        types: Array.from(types),
      });
    }
  } catch {
    // Non-fatal
  }
  return out;
}

async function fetchBbcSportMatches(sport, homeNorm, awayNorm) {
  const bbcUrl =
    sport === 'soccer'
      ? 'https://feeds.bbci.co.uk/sport/football/rss.xml'
      : sport === 'tennis'
      ? 'https://feeds.bbci.co.uk/sport/tennis/rss.xml'
      : 'https://feeds.bbci.co.uk/sport/rss.xml';

  let cached = bbcFeedCache.get(bbcUrl);
  if (!cached || Date.now() - cached.ts > 300000) {
    const xml = await fetchTextProxied(bbcUrl, 7000);
    const items = [];
    if (xml) {
      try {
        const doc = new DOMParser().parseFromString(xml, 'text/xml');
        for (const it of Array.from(doc.querySelectorAll('item')).slice(0, 40)) {
          const title = it.querySelector('title')?.textContent?.trim() || '';
          const desc = it.querySelector('description')?.textContent?.trim() || '';
          const link = it.querySelector('link')?.textContent?.trim() || '';
          const pubDate = it.querySelector('pubDate')?.textContent?.trim() || '';
          if (title) items.push({ title, desc, link, pubDate, norm: normalizeSearchText(`${title} ${desc}`) });
        }
      } catch {
        // Ignore
      }
    }
    cached = { ts: Date.now(), items };
    bbcFeedCache.set(bbcUrl, cached);
  }

  return cached.items
    .filter((i) => (homeNorm.length >= 4 && i.norm.includes(homeNorm)) || (awayNorm.length >= 4 && i.norm.includes(awayNorm)))
    .slice(0, 3)
    .map((i) => {
      const { tags, types } = detectBuzzTags(`${i.title} ${i.desc}`);
      return {
        title: i.title,
        link: i.link,
        source: 'BBC Sport Oficial',
        date: i.pubDate ? new Date(i.pubDate).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '',
        tags,
        types: Array.from(types),
      };
    });
}

function dedupeByTitle(list, cap = 10) {
  const seen = new Set();
  return list
    .filter((n) => {
      const k = normalizeSearchText(n.title).slice(0, 48);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, cap);
}

async function fetchLiveNewsAndBuzz(match, summary) {
  const qSimple = `${match.home.name} ${match.away.name}`;
  const qEnc = encodeURIComponent(qSimple);
  const homeNorm = normalizeSearchText(match.home.name);
  const awayNorm = normalizeSearchText(match.away.name);

  // Run 5 official, commentator & community streams in parallel
  const [rssOfficialEs, rssCommentatorsEs, rssAnalystsEn, redditRss, espnNews, bbcOfficial] = await Promise.all([
    // 1. Official press & injury/lineup reports (ES)
    fetchTextProxied(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`${qSimple} alineacion OR lesionados OR bajas OR oficial OR convocatoria`)}&hl=es-419&gl=MX&ceid=MX:es-419`,
      8500
    ),
    // 2. Commentators, journalists & tactical previews (ES: ESPN, TUDN, Marca, AS, Mediotiempo)
    fetchTextProxied(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`${qSimple} comentarista OR analista OR opinion OR previa OR pronostico OR cronica`)}&hl=es-419&gl=MX&ceid=MX:es-419`,
      8500
    ),
    // 3. International analysts, beat writers & expert previews (EN)
    fetchTextProxied(
      `https://news.google.com/rss/search?q=${encodeURIComponent(`${qSimple} preview OR analyst OR expert picks OR injury report`)}&hl=en-US&gl=US&ceid=US:en`,
      8500
    ),
    // 4. Live Reddit fan/community discussions
    fetchTextProxied(`https://www.reddit.com/search.rss?q=${qEnc}&sort=new&t=week&limit=8`, 8500),
    // 5. Official ESPN league news (skip unsupported minor/numeric paths to avoid CORS/500 noise!)
    !UNSUPPORTED_ESPN_TEAM_PATHS.test(match.leaguePath || '')
      ? fetchJsonSmart(`${ESPN_SITE}/${match.leaguePath}/news?limit=25`, false, 8000, true).catch(() => null)
      : Promise.resolve(null),
    // 6. Official BBC Sport RSS
    fetchBbcSportMatches(match.sport, homeNorm, awayNorm).catch(() => []),
  ]);

  // --- STREAM A: OFFICIAL SOURCES ---
  const officialList = [];

  // ESPN Official Match Preview Story (directly inside /summary!)
  if (summary?.article?.headline) {
    const a = summary.article;
    const { tags, types } = detectBuzzTags(`${a.headline} ${a.description || ''}`);
    officialList.push({
      title: a.headline,
      link: a.links?.web?.href || '',
      source: `ESPN Oficial${a.byline ? ' · ' + a.byline : ''}`,
      date: a.published ? new Date(a.published).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : 'Oficial',
      tags: ['🏛️ Crónica Oficial', ...tags],
      types: Array.from(types),
    });
  }

  for (const art of espnNews?.articles || []) {
    const norm = normalizeSearchText(`${art.headline || ''} ${art.description || ''}`);
    if ((homeNorm.length >= 3 && norm.includes(homeNorm)) || (awayNorm.length >= 3 && norm.includes(awayNorm))) {
      const { tags, types } = detectBuzzTags(`${art.headline} ${art.description || ''}`);
      officialList.push({
        title: art.headline,
        link: art.links?.web?.href || '',
        source: `ESPN Oficial${art.byline ? ' · ' + art.byline : ''}`,
        date: art.published ? new Date(art.published).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '',
        tags,
        types: Array.from(types),
      });
    }
  }

  officialList.push(...bbcOfficial);
  officialList.push(...parseGoogleRssItems(rssOfficialEs, 'Prensa Oficial ES', 6));

  // --- STREAM B: COMMENTATORS & ANALYSTS ---
  const commentatorsList = [
    ...parseGoogleRssItems(rssCommentatorsEs, 'Comentaristas / Previa ES', 6),
    ...parseGoogleRssItems(rssAnalystsEn, 'Analistas / Beat Writers EN', 6),
  ];

  // --- STREAM C: COMMUNITY (REDDIT) ---
  const communityPosts = [];
  if (redditRss) {
    try {
      const doc = new DOMParser().parseFromString(redditRss, 'text/xml');
      for (const en of Array.from(doc.querySelectorAll('entry')).slice(0, 6)) {
        const title = en.querySelector('title')?.textContent?.trim() || '';
        const link = en.querySelector('link')?.getAttribute('href') || '';
        const author = en.querySelector('author > name')?.textContent?.trim() || 'usuario';
        const cat = en.querySelector('category')?.getAttribute('label') || 'r/sports';
        const rawContent = en.querySelector('content')?.textContent || '';
        const snippet = rawContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
        if (!title) continue;
        const { tags, types } = detectBuzzTags(`${title} ${snippet}`);
        communityPosts.push({
          subreddit: cat,
          author: author.replace(/^\/u\//, ''),
          title,
          snippet,
          score: '—',
          commentsCount: 'Hilo',
          url: link,
          tags,
          types: Array.from(types),
        });
      }
    } catch {
      // Ignore
    }
  }

  const official = dedupeByTitle(officialList, 10);
  const commentators = dedupeByTitle(commentatorsList, 10);

  // --- NLP THERMOMETER ACROSS OFFICIAL + COMMENTATORS + COMMUNITY ---
  const allItems = [...official, ...commentators, ...communityPosts];
  const counts = { injury: 0, rotation: 0, upset: 0, return: 0, weather: 0, analyst: 0 };
  const favNorm = normalizeSearchText(match.analysis.favName);
  let favInjuryMentions = 0;

  for (const it of allItems) {
    const normTitle = normalizeSearchText(`${it.title} ${it.snippet || ''}`);
    for (const tp of it.types || []) {
      if (counts[tp] !== undefined) counts[tp]++;
    }
    if ((it.types || []).includes('injury') && favNorm.length >= 3 && normTitle.includes(favNorm)) {
      favInjuryMentions++;
    }
  }

  let sentimentLogitDelta = 0;
  let statusLabel = '🟢 Panorama Limpio en Prensa Oficial y Comentaristas';
  let tone = 'clean';
  let summaryText = `Se revisaron ${official.length} fuentes oficiales, ${commentators.length} análisis de comentaristas y ${communityPosts.length} hilos de comunidad sin alertas críticas en contra del favorito.`;

  if (favInjuryMentions >= 2 || counts.rotation >= 2) {
    sentimentLogitDelta = -0.10;
    statusLabel = '🚨 Alerta en Prensa / Comentaristas (Bajas o Rotación Detectadas)';
    tone = 'danger';
    summaryText = `Atención: ${counts.injury} nota(s) mencionan lesiones (${favInjuryMentions} ligadas a ${match.analysis.favName}) y ${counts.rotation} mencionan posible rotación. Revisa titulares antes de meterlo a un ticket grande.`;
  } else if (counts.upset >= 2 || counts.injury >= 2) {
    sentimentLogitDelta = -0.05;
    statusLabel = '⚠️ Precaución en Comentarios (Menciones de Bajas / Posible Sorpresa)';
    tone = 'warn';
    summaryText = `Analistas y prensa reportan ${counts.injury} mención(es) de bajas y ${counts.upset} alerta(s) de partido trampa/sorpresa.`;
  } else if (counts.return >= 1 && counts.injury === 0) {
    sentimentLogitDelta = 0.04;
    statusLabel = '✅ Señal Positiva en Prensa (Regresos / Titulares Confirmados)';
    tone = 'good';
    summaryText = `Reportes oficiales y previos destacan regresos o plantel completo (${counts.return} mención positiva, 0 alertas de rotación).`;
  }

  return {
    official,
    commentators,
    community: communityPosts.slice(0, 6),
    thermometer: {
      totalSources: allItems.length,
      counts,
      favInjuryMentions,
      sentimentLogitDelta,
      statusLabel,
      tone,
      summaryText,
    },
  };
}

// =========================================================================
// 8. REFINED INTELLIGENT AI VERDICT (FUSES LAST-10 + ESPN PREDICTOR + PRESS)
// =========================================================================
function computeRefinedVerdict(match, predictor, h10, a10, refinedPoisson, injuries, buzz, physMath) {
  const { analysis, sport } = match;
  const favSide = analysis.favSide;
  const sources = [];

  // Source 1: Sharp Power/Shin Market (anchor)
  if (analysis.marketProb !== null) {
    sources.push({ prob: analysis.marketProb / 100, weight: 0.60 });
  } else {
    sources.push({ prob: analysis.probPct / 100, weight: 0.45 });
  }

  // Source 2: Official ESPN BPI/FPI Win Predictor (when present!)
  let espnFavPct = null;
  if (predictor?.homePct && predictor?.awayPct) {
    espnFavPct = favSide === 'home' ? predictor.homePct : predictor.awayPct;
    sources.push({ prob: espnFavPct / 100, weight: 0.20 });
  }

  // Source 3: Real Last-10 + Pythagorean Efficiency Evidence
  let last10FavPct = null;
  if (sport === 'soccer' && refinedPoisson) {
    const pFav = favSide === 'home' ? refinedPoisson.homeWinPct : refinedPoisson.awayWinPct;
    last10FavPct = Math.max(25, Math.min(92, pFav));
    sources.push({ prob: last10FavPct / 100, weight: 0.20 });
  } else if (h10 && a10 && h10.n >= 4 && a10.n >= 4) {
    const hPyth = physMath?.efficiency?.home?.pythWinPct ?? h10.winRate * 100;
    const aPyth = physMath?.efficiency?.away?.pythWinPct ?? a10.winRate * 100;
    const favRate = favSide === 'home' ? hPyth / 100 : aPyth / 100;
    const dogRate = favSide === 'home' ? aPyth / 100 : hPyth / 100;
    const p10 = 0.5 + (favRate - dogRate) * 0.45;
    last10FavPct = +(Math.max(0.25, Math.min(0.89, p10)) * 100).toFixed(1);
    sources.push({ prob: last10FavPct / 100, weight: 0.20 });
  }

  // Situational + Physico-Mathematical logit adjustments (Press + Injuries + OLS Momentum + Biomechanics)
  let extraLogit = buzz.thermometer.sentimentLogitDelta || 0;
  const favInjOut = (favSide === 'home' ? injuries.home : injuries.away).filter((i) => /out|injured|doubtful/i.test(i.status)).length;
  const dogInjOut = (favSide === 'home' ? injuries.away : injuries.home).filter((i) => /out|injured|doubtful/i.test(i.status)).length;
  if (favInjOut >= 3 && favInjOut > dogInjOut) extraLogit -= 0.08;
  if (dogInjOut >= 3 && dogInjOut > favInjOut) extraLogit += 0.06;

  // OLS Momentum Slope adjustment (bounded)
  const regFav = favSide === 'home' ? physMath?.regression?.home : physMath?.regression?.away;
  const regDog = favSide === 'home' ? physMath?.regression?.away : physMath?.regression?.home;
  if (regFav && regDog) {
    const slopeDiff = regFav.marginOLS.slope - regDog.marginOLS.slope;
    extraLogit += Math.max(-0.08, Math.min(0.08, slopeDiff * 0.04));
  }

  // Biomechanical ACWR/Fatigue asymmetry adjustment (bounded)
  const bioFav = favSide === 'home' ? physMath?.biomechanics?.home : physMath?.biomechanics?.away;
  const bioDog = favSide === 'home' ? physMath?.biomechanics?.away : physMath?.biomechanics?.home;
  if (bioFav && bioDog) {
    const fatGap = bioDog.fatigueIndex - bioFav.fatigueIndex; // positive = dog more tired
    extraLogit += Math.max(-0.09, Math.min(0.09, fatGap * 0.0025));
  }

  // Anchor on card's calibrated probability + bounded deep-evidence shift (±5.5pp) so card & modal NEVER wildly contradict!
  const cardProb = analysis.probPct;
  const rawRefined = bayesianLogitFuse(sources, extraLogit) * 100;
  let refinedProbPct = +(cardProb + Math.max(-5.5, Math.min(5.5, (rawRefined - cardProb) * 0.65))).toFixed(1);
  if (sport === 'nhl') refinedProbPct = Math.min(refinedProbPct, 69.5);
  refinedProbPct = +Math.max(50, Math.min(95, refinedProbPct)).toFixed(1);

  const deltaVsBase = +(refinedProbPct - cardProb).toFixed(1);
  const refinedEV = computeEVandKelly(refinedProbPct, analysis.estOdds, APP_CONFIG.defaultBankroll);
  const refinedTier = getTier(refinedProbPct);

  // Guaranteed coherent 90% range centered strictly around refinedProbPct (probLow <= refinedProbPct <= probHigh ALWAYS!)
  const baseHW =
    typeof analysis.probLow === 'number' && typeof analysis.probHigh === 'number'
      ? Math.max(2.0, (analysis.probHigh - analysis.probLow) / 2)
      : 6.0;
  const refinedProbLow = +Math.max(5.0, refinedProbPct - baseHW).toFixed(1);
  const refinedProbHigh = +Math.min(98.5, refinedProbPct + baseHW).toFixed(1);
  const favNm = analysis.favName || 'Favorito';
  const refinedRecAction =
    refinedProbPct >= 85
      ? sport === 'soccer'
        ? `Gana ${favNm} (PA 90')`
        : sport === 'tennis'
        ? `Gana ${favNm}`
        : `Gana ${favNm} (ML / PA)`
      : refinedProbPct >= 75
      ? sport === 'soccer'
        ? `Gana ${favNm} (PA)`
        : `Gana ${favNm}`
      : refinedProbPct >= 70
      ? `Lean Sólido: ${favNm}`
      : `Ventaja Estadística: ${favNm}`;

  // Build crisp 3-bullet Intelligent AI Synthesis
  const narrative = [];
  if (espnFavPct !== null && last10FavPct !== null) {
    narrative.push(
      `📐 **Cruce cuantitativo de 3 motores:** Mercado sin vig (${analysis.marketProb ?? 'N/D'}%) · ESPN Oficial (${espnFavPct}%) · Últimos 10 PJ (${last10FavPct}%) → Probabilidad Refinada **${refinedProbPct}%**.`
    );
  } else if (last10FavPct !== null) {
    narrative.push(
      `📐 **Cruce cuantitativo:** Mercado (${analysis.marketProb ?? 'N/D'}%) + Forma real últimos 10 PJ (${last10FavPct}%) → Probabilidad Refinada **${refinedProbPct}%** (${deltaVsBase >= 0 ? '+' : ''}${deltaVsBase}% vs escaneo rápido).`
    );
  } else {
    narrative.push(
      `📐 **Evaluación final SportIQ:** Probabilidad estimada **${refinedProbPct}%** · Valor esperado **${refinedEV.evPct >= 0 ? '+' : ''}${refinedEV.evPct}% EV** (cuota justa ${refinedEV.fairOdds}x).`
    );
  }

  narrative.push(`🎙️ **Lectura oficial y comentaristas:** ${buzz.thermometer.summaryText}`);

  if (sport === 'soccer' && refinedPoisson) {
    const dcBest =
      favSide === 'home'
        ? { lbl: `1X (${match.home.name} o Empate)`, p: refinedPoisson.doubleChance1XPct }
        : { lbl: `X2 (${match.away.name} o Empate)`, p: refinedPoisson.doubleChanceX2Pct };
    narrative.push(
      `🎯 **Estrategia inteligente:** ${
        refinedProbPct >= 75
          ? `Luz verde para **${analysis.recAction}**; alternativa ultra-segura: **${dcBest.lbl} (${dcBest.p}%)** o **↑ 1.5 Goles (${refinedPoisson.over15Pct}%)**.`
          : `Ganador directo es riesgoso (${refinedProbPct}%) — mejor proteger con **${dcBest.lbl} (${dcBest.p}%)** o **↑ 1.5 Goles (${refinedPoisson.over15Pct}%)** si paga bien.`
      }`
    );
  } else {
    narrative.push(
      `🎯 **Estrategia inteligente:** ${
        refinedProbPct >= 80
          ? `Apto para **Ticket Seguro** (${refinedTier.short})${refinedEV.suggestedMXN ? ` · Kelly ¼ sugiere $${refinedEV.suggestedMXN} MXN` : ''}.`
          : refinedProbPct >= 75
          ? `Apto para **Ticket Seguro a Medida / Soñadora** cuidando bajas de último minuto.`
          : `NO recomendado para boleto seguro — demasiado volátil (${refinedProbPct}%).`
      }`
    );
  }

  return {
    refinedProbPct,
    refinedProbLow,
    refinedProbHigh,
    refinedRecAction,
    deltaVsBase,
    espnFavPct,
    last10FavPct,
    refinedEV,
    refinedTier,
    narrative,
  };
}

// =========================================================================
// MASTER DEEP RESEARCH ENTRYPOINT
// =========================================================================
export async function runFullMatchInvestigation(match) {
  const cacheKey = `${match.uid}:${match.state}:${Math.floor(Date.now() / (match.state === 'in' ? 45000 : 180000))}`;
  if (deepResultCache.has(cacheKey)) return deepResultCache.get(cacheKey);

  const isTeamSport = match.sport !== 'tennis' && match.sport !== 'ufc';
  const summaryPath = match.leaguePath === 'soccer/all' ? 'soccer/eng.1' : match.leaguePath;

  const [
    weather,
    summary,
    homeLast10,
    awayLast10,
    homeStats,
    awayStats,
    standingsMap,
  ] = await Promise.all([
    fetchMatchWeather(match),
    isTeamSport && !UNSUPPORTED_ESPN_TEAM_PATHS.test(summaryPath)
      ? fetchJsonSmart(`${ESPN_SITE}/${summaryPath}/summary?event=${match.espnEventId}`, false, 11000, true).catch(() => null)
      : Promise.resolve(null),
    isTeamSport && match.leaguePath !== 'soccer/all' ? fetchTeamLast10(match.leaguePath, match.home.id) : Promise.resolve([]),
    isTeamSport && match.leaguePath !== 'soccer/all' ? fetchTeamLast10(match.leaguePath, match.away.id) : Promise.resolve([]),
    isTeamSport && match.leaguePath !== 'soccer/all' ? fetchTeamSeasonStats(match.leaguePath, match.home.id) : Promise.resolve({}),
    isTeamSport && match.leaguePath !== 'soccer/all' ? fetchTeamSeasonStats(match.leaguePath, match.away.id) : Promise.resolve({}),
    isTeamSport && match.leaguePath !== 'soccer/all' ? fetchLeagueStandings(match.leaguePath) : Promise.resolve(new Map()),
  ]);

  // Fetch Official + Commentator + Community buzz & REAL Player Props (Last-10 gamelogs!) in parallel
  const [buzz, playerProps] = await Promise.all([
    fetchLiveNewsAndBuzz(match, summary),
    analyzeMatchPlayerProps(match, summary, {
      home: match.home.injuries || [],
      away: match.away.injuries || [],
    }).catch(() => ({ players: [], usageAlerts: [] })),
  ]);

  match.weather = weather;

  let hGames = homeLast10;
  let aGames = awayLast10;
  if ((!hGames.length || !aGames.length) && Array.isArray(summary?.lastFiveGames)) {
    for (const block of summary.lastFiveGames) {
      const tid = String(block.team?.id || '');
      const parsed = (block.events || []).map((ev) => {
        const sc = String(ev.score || '').split('-').map((x) => parseInt(x.trim(), 10));
        const myScore = Number.isNaN(sc[0]) ? 0 : sc[0];
        const oppScore = Number.isNaN(sc[1]) ? 0 : sc[1];
        return {
          dateISO: ev.gameDate || '',
          date: (ev.gameDate || '').slice(0, 10),
          isHome: ev.atVs !== '@',
          oppId: String(ev.opponent?.id || ''),
          oppName: ev.opponent?.shortDisplayName || ev.opponent?.displayName || 'Rival',
          myScore,
          oppScore,
          totalScore: myScore + oppScore,
          result: ev.gameResult || (myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D'),
          scoreStr: ev.score || `${myScore}-${oppScore}`,
        };
      });
      if (tid === match.home.id && !hGames.length) hGames = parsed;
      if (tid === match.away.id && !aGames.length) aGames = parsed;
    }
  }

  const h10 = summarizeLast10(hGames, true, match.sport);
  const a10 = summarizeLast10(aGames, false, match.sport);
  const sharedOpponents = findSharedOpponents(hGames, aGames);

  const homeStanding = standingsMap.get(match.home.id) || null;
  const awayStanding = standingsMap.get(match.away.id) || null;
  const motivation = {
    home: evaluateMotivation(homeStanding, match.leagueId, match.home.name),
    away: evaluateMotivation(awayStanding, match.leagueId, match.away.name),
  };

  // Official Referees / Officials & Broadcast
  const officials = (summary?.gameInfo?.officials || [])
    .map((o) => `${o.displayName || o.fullName || ''}${o.position?.displayName ? ` (${o.position.displayName})` : ''}`)
    .filter(Boolean);
  const officialInfo = {
    referees: officials,
    broadcast: match.broadcast || '',
    attendance: summary?.gameInfo?.attendance || null,
  };

  const extractInjId = (ath) => {
    if (ath?.id && /^\d+$/.test(String(ath.id))) return String(ath.id);
    const u = String(ath?.uid || '').match(/~a:(\d+)/);
    if (u) return u[1];
    for (const lk of ath?.links || []) {
      const m = String(lk?.href || '').match(/\/id\/(\d+)\b/);
      if (m) return m[1];
    }
    return '';
  };

  const injuries = {
    home: [...(match.home.injuries || [])],
    away: [...(match.away.injuries || [])],
  };
  if (Array.isArray(summary?.injuries)) {
    const mergeSide = (existing, incoming) => {
      const byName = new Map(existing.map((x) => [String(x.name || '').toLowerCase(), x]));
      return incoming.map((inc) => {
        const prev = byName.get(String(inc.name || '').toLowerCase()) || {};
        return {
          ...prev,
          ...inc,
          id: inc.id || prev.id || '',
          headshot: inc.headshot || prev.headshot || '',
          dateISO: inc.dateISO || prev.dateISO || '',
          bodyPart: inc.bodyPart || prev.bodyPart || '',
          returnDate: inc.returnDate || prev.returnDate || '',
          shortComment: inc.shortComment || prev.shortComment || inc.detail || '',
        };
      });
    };
    for (const block of summary.injuries) {
      const tid = String(block.team?.id || '');
      const list = (block.injuries || []).map((inj) => ({
        id: extractInjId(inj.athlete),
        name: inj.athlete?.displayName || 'Jugador',
        pos: inj.athlete?.position?.abbreviation || '',
        headshot: inj.athlete?.headshot?.href || '',
        status: inj.status || 'Duda',
        dateISO: inj.date || '',
        bodyPart: [inj.details?.side, inj.details?.type, inj.details?.detail].filter(Boolean).join(' '),
        returnDate: inj.details?.returnDate || '',
        shortComment: inj.shortComment || inj.longComment || '',
        detail: inj.details?.detail || inj.details?.type || inj.shortComment || '',
      }));
      if (tid === String(match.home.id) && list.length) injuries.home = mergeSide(injuries.home, list);
      if (tid === String(match.away.id) && list.length) injuries.away = mergeSide(injuries.away, list);
    }
  }
  // V35: Keep match.home/away injury arrays & counts synchronized with hydrated summary.injuries
  if (injuries.home.length || injuries.away.length) {
    match.home.injuries = injuries.home;
    match.home.injuriesCount = injuries.home.length;
    match.away.injuries = injuries.away;
    match.away.injuriesCount = injuries.away.length;
  }

  const lineups = { home: [], away: [] };
  for (const rBlock of summary?.rosters || []) {
    const tid = String(rBlock.team?.id || '');
    const formation = rBlock.formation || '';
    const players = (rBlock.roster || [])
      .filter((p) => p.starter)
      .slice(0, 11)
      .map((p) => ({
        name: p.athlete?.displayName || p.athlete?.shortName || '',
        pos: p.position?.abbreviation || '',
        jersey: p.jersey || '',
        stats: (p.stats || []).slice(0, 3).map((s) => `${s.abbreviation || s.name}:${s.displayValue}`).join(' '),
      }));
    if (tid === match.home.id) lineups.home = { formation, players };
    if (tid === match.away.id) lineups.away = { formation, players };
  }

  const leaders = { home: [], away: [] };
  for (const lb of summary?.leaders || []) {
    const tid = String(lb.team?.id || '');
    const items = [];
    for (const cat of (lb.leaders || []).slice(0, 6)) {
      const top = cat.leaders?.[0];
      if (!top) continue;
      items.push({
        category: cat.displayName || cat.shortDisplayName || cat.name,
        player: top.athlete?.displayName || '',
        pos: top.athlete?.position?.abbreviation || '',
        value: top.displayValue || '',
      });
    }
    if (tid === match.home.id) leaders.home = items;
    else if (tid === match.away.id) leaders.away = items;
  }

  const headToHead = [];
  for (const b of summary?.headToHeadGames || []) {
    for (const ev of b.events || []) {
      headToHead.push({
        date: (ev.gameDate || '').slice(0, 10),
        score: ev.score || `${ev.homeTeamScore ?? ''}-${ev.awayTeamScore ?? ''}`,
        result: ev.gameResult || '',
        league: ev.leagueName || '',
      });
    }
  }

  const predictor = summary?.predictor
    ? {
        homePct: summary.predictor.homeTeam?.gameProjection ? +Number(summary.predictor.homeTeam.gameProjection).toFixed(1) : null,
        awayPct: summary.predictor.awayTeam?.gameProjection ? +Number(summary.predictor.awayTeam.gameProjection).toFixed(1) : null,
      }
    : null;

  const oddsList = (summary?.pickcenter || []).slice(0, 4).map((pc) => ({
    provider: pc.provider?.name || 'Mercado',
    details: pc.details || '',
    overUnder: pc.overUnder ?? null,
    homeDec: americanToDecimal(pc.homeTeamOdds?.moneyLine),
    awayDec: americanToDecimal(pc.awayTeamOdds?.moneyLine),
  }));

  const { rows: marketsTable, refinedPoisson } = buildMarketsTable(match, h10, a10, homeStats, awayStats);
  const tacticalClash = buildTacticalClash(match, h10, a10, homeStats, awayStats);

  // V5 Full Physico-Mathematical Laboratory (Arithmetic Efficiency, OLS Regression, Pearson r, Physics ρ, Biomechanics ACWR, Monte Carlo 2,000)
  const efficiency = {
    home: computeEfficiencyMetrics(match.sport, hGames, homeStats),
    away: computeEfficiencyMetrics(match.sport, aGames, awayStats),
  };
  const regression = {
    home: analyzeTeamRegression(hGames),
    away: analyzeTeamRegression(aGames),
  };
  const physics = computeAtmosphericPhysics(weather || { isIndoor: match.venue.indoor }, match.sport);
  const biomechanics = {
    home: computeBiomechanicalProfile({ ...match.home, injuries: injuries.home }, hGames, weather, false, match.sport),
    away: computeBiomechanicalProfile({ ...match.away, injuries: injuries.away }, aGames, weather, true, match.sport),
  };
  const mcParams = {};
  if (refinedPoisson && match.analysis?.poisson) {
    // Blend Last-10 lambdas with market-anchored Poisson so Sim 10k stays harmonized with the match's real favorite!
    mcParams.lambdaHome = +(match.analysis.poisson.lambdaHome * 0.62 + refinedPoisson.lambdaHome * 0.38).toFixed(2);
    mcParams.lambdaAway = +(match.analysis.poisson.lambdaAway * 0.62 + refinedPoisson.lambdaAway * 0.38).toFixed(2);
  } else if (refinedPoisson) {
    mcParams.lambdaHome = refinedPoisson.lambdaHome;
    mcParams.lambdaAway = refinedPoisson.lambdaAway;
  } else if (h10 && a10) {
    mcParams.expectedTotal = +((h10.weightedGF + a10.weightedGA + a10.weightedGF + h10.weightedGA) / 2).toFixed(1);
  }
  const monteCarlo = runMonteCarloMatch(match, mcParams, 2000);
  const sim10k = runDeepMatchSimulation10k(match, {
    ...mcParams,
    bioHome: biomechanics.home,
    bioAway: biomechanics.away,
    physics,
  });
  const spatial = await buildSpatialShotAnalysis(match, summary, hGames).catch(() => null);
  const tacticalDecisions = buildTacticalDecisions(match, physics, biomechanics.home, biomechanics.away, regression.home, regression.away);

  const physMath = {
    efficiency,
    regression,
    physics,
    biomechanics,
    monteCarlo,
    sim10k,
    tacticalDecisions,
  };

  const omnisport = computeOmnisportIntelligence(match, {
    physics,
    probPct: match.analysis?.probPct,
    favSide: match.analysis?.favSide,
    vigPct: match.analysis?.vigPct,
    steamSignal: match.analysis?.steamSignal,
  });

  const refinedVerdict = computeRefinedVerdict(match, predictor, h10, a10, refinedPoisson, injuries, buzz, physMath);

  // V7 Real-Time Live Box-Score Telemetry (from ESPN summary.boxscore.teams — works for Soccer, NBA, NCAAB, NCAAW, NFL, NCAAF, NHL!)
  const liveBoxStats = [];
  if (Array.isArray(summary?.boxscore?.teams) && summary.boxscore.teams.length >= 2) {
    const bHome = summary.boxscore.teams.find((t) => String(t.team?.id) === String(match.home.id)) || summary.boxscore.teams[0];
    const bAway = summary.boxscore.teams.find((t) => String(t.team?.id) === String(match.away.id)) || summary.boxscore.teams[1];
    const awayMap = new Map((bAway.statistics || []).map((s) => [s.name || s.label, s.displayValue ?? '']));
    for (const s of (bHome.statistics || []).slice(0, 14)) {
      const k = s.name || s.label;
      if (!k || s.displayValue === undefined) continue;
      liveBoxStats.push({
        label: s.label || s.abbreviation || s.name,
        homeVal: s.displayValue,
        awayVal: awayMap.get(k) ?? '—',
      });
    }
  }

  const result = {
    weather,
    predictor,
    officialInfo,
    headToHead,
    homeGames: hGames,
    awayGames: aGames,
    homeStats,
    awayStats,
    h10,
    a10,
    sharedOpponents,
    standings: { home: homeStanding, away: awayStanding },
    motivation,
    injuries,
    lineups,
    leaders,
    marketsTable,
    refinedPoisson,
    tacticalClash,
    oddsList,
    buzz,
    playerProps,
    physMath,
    spatial,
    omnisport,
    refinedVerdict,
    liveIntel: match.analysis?.liveIntel || null,
    liveBoxStats,
    rawSummary: summary || null,
  };

  deepResultCache.set(cacheKey, result);
  return result;
}
