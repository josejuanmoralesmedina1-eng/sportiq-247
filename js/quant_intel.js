// SportIQ 24/7 v12 QUANT MASTER — Real Per-Team ESPN Stats, Own 15-Min Steam Tracker,
// Blowout / Rotation Intelligence & Empirical Bayes Self-Calibration Loop

import { APP_CONFIG, getTier } from './config.js';
import {
  applyTemperatureCalibration,
  bayesianLogitFuse,
  computeEVandKelly,
  studentTCDF,
} from './math.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const TEAM_STATS_CACHE_KEY = 'sportiq247_team_stats_v1';
const LINE_SNAPS_KEY = 'sportiq247_line_snaps_v1';
const TEAM_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const SNAP_RETENTION_MS = 48 * 60 * 60 * 1000; // 48 hours

const memTeamStats = new Map();
let teamCacheHydrated = false;

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

function loadTeamCacheFromStorage() {
  if (teamCacheHydrated) return;
  teamCacheHydrated = true;
  try {
    const raw = localStorage.getItem(TEAM_STATS_CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    const now = Date.now();
    for (const [k, v] of Object.entries(obj || {})) {
      if (v && v.ts && now - v.ts < TEAM_CACHE_TTL_MS && v.stats) {
        memTeamStats.set(k, v);
      }
    }
  } catch {
    // Ignore storage issues
  }
}

function saveTeamCacheToStorage() {
  try {
    const now = Date.now();
    const out = {};
    let count = 0;
    for (const [k, v] of memTeamStats.entries()) {
      if (now - v.ts < TEAM_CACHE_TTL_MS && count < 220) {
        out[k] = v;
        count++;
      }
    }
    localStorage.setItem(TEAM_STATS_CACHE_KEY, JSON.stringify(out));
  } catch {
    // Ignore quota
  }
}

async function fetchStatsJson(url, timeoutMs = 8000) {
  const tryOne = async (u) => {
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
    const d = await tryOne(`/api/espn?soft=1&url=${encodeURIComponent(url)}`);
    if (d && d.ok === false && d.upstreamStatus) throw new Error('team_stats_unavailable');
    return d;
  }
  try {
    return await tryOne(url);
  } catch {
    if (isLocalServer()) {
      return await tryOne(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    throw new Error('team_stats_unavailable');
  }
}

function flattenEspnStats(data) {
  const map = new Map();
  const cats =
    data?.results?.stats?.categories ||
    data?.splits?.categories ||
    data?.statistics?.splits?.categories ||
    [];

  for (const cat of cats) {
    for (const st of cat.stats || []) {
      const nm = String(st.name || '').toLowerCase();
      const abbr = String(st.abbreviation || '').toLowerCase();
      const val = Number(st.value);
      const pg = Number(st.perGameValue);
      const disp = parseFloat(String(st.displayValue ?? '').replace(/,/g, ''));
      const entry = {
        value: Number.isFinite(val) ? val : Number.isFinite(disp) ? disp : null,
        perGame: Number.isFinite(pg) ? pg : null,
      };
      if (nm && !map.has(nm)) map.set(nm, entry);
      if (abbr && !map.has(`abbr:${abbr}`)) map.set(`abbr:${abbr}`, entry);
    }
  }
  return map;
}

function pickStat(map, names, preferPerGame = true) {
  for (const n of names) {
    const rec = map.get(n);
    if (!rec) continue;
    if (preferPerGame && rec.perGame !== null && rec.perGame > 0) return rec.perGame;
    if (rec.value !== null) return rec.value;
  }
  return null;
}

function parseTeamStatsProfile(data, sport) {
  const map = flattenEspnStats(data);
  if (!map.size) return null;

  const gp = pickStat(map, ['gamesplayed', 'appearances', 'abbr:gp'], false);
  const safeDiv = (totalVal) => (totalVal !== null && gp && gp > 0 ? totalVal / gp : totalVal);

  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
    const pts = pickStat(map, ['avgpoints', 'points'], true);
    const reb = pickStat(map, ['avgrebounds', 'totalrebounds', 'rebounds'], true);
    const ast = pickStat(map, ['avgassists', 'assists'], true);
    const threePM = pickStat(map, ['avgthreepointfieldgoalsmade', 'threepointfieldgoalsmade'], true);
    const fgPct = pickStat(map, ['fieldgoalpct'], false);
    const threePct = pickStat(map, ['threepointfieldgoalpct'], false);
    const tov = pickStat(map, ['avgturnovers', 'turnovers'], true);

    const cleanPts = pts && pts > 200 ? safeDiv(pts) : pts;
    const cleanReb = reb && reb > 100 ? safeDiv(reb) : reb;
    const cleanAst = ast && ast > 60 ? safeDiv(ast) : ast;
    const clean3PM = threePM && threePM > 35 ? safeDiv(threePM) : threePM;

    if (!cleanPts && !cleanReb && !cleanAst) return null;
    return {
      source: 'ESPN Oficial',
      gp: gp ? Math.round(gp) : null,
      ptsPG: cleanPts ? +cleanPts.toFixed(1) : null,
      rebPG: cleanReb ? +cleanReb.toFixed(1) : null,
      astPG: cleanAst ? +cleanAst.toFixed(1) : null,
      threePMPG: clean3PM ? +clean3PM.toFixed(1) : null,
      fgPct: fgPct ? +fgPct.toFixed(1) : null,
      threePct: threePct ? +threePct.toFixed(1) : null,
      tovPG: tov && tov > 35 ? +safeDiv(tov).toFixed(1) : tov ? +tov.toFixed(1) : null,
    };
  }

  if (sport === 'soccer') {
    const goals = pickStat(map, ['totalgoals', 'goals'], false);
    const shots = pickStat(map, ['totalshots', 'shots'], false);
    const sot = pickStat(map, ['shotsontarget'], false);
    const corners = pickStat(map, ['woncorners', 'corners'], false);
    const poss = pickStat(map, ['possessionpct'], false);
    const yellows = pickStat(map, ['yellowcards'], false);
    const passes = pickStat(map, ['accuratepasses', 'totalpasses'], false);

    const denom = gp && gp >= 2 ? gp : null;
    const perG = (v, cap) => {
      if (v === null) return null;
      if (denom && v > cap) return +(v / denom).toFixed(2);
      return +v.toFixed(2);
    };

    const out = {
      source: 'ESPN Oficial',
      gp: denom ? Math.round(denom) : null,
      goalsPG: perG(goals, 4.5),
      shotsPG: perG(shots, 28),
      sotPG: perG(sot, 12),
      cornersPG: perG(corners, 14),
      possessionPct: poss && poss > 20 && poss < 85 ? +poss.toFixed(1) : null,
      yellowsPG: perG(yellows, 6),
      passesPG: perG(passes, 900),
    };
    if (out.shotsPG === null && out.cornersPG === null && out.goalsPG === null) return null;
    return out;
  }

  if (sport === 'nfl' || sport === 'ncaaf') {
    const pts = pickStat(map, ['totalpointspergame', 'pointspergame', 'totalpoints'], true);
    const passYds = pickStat(map, ['netpassingyardspergame', 'passingyardspergame', 'netpassingyards', 'passingyards'], true);
    const rushYds = pickStat(map, ['rushingyardspergame', 'rushingyards'], true);
    const cleanPts = pts && pts > 80 ? safeDiv(pts) : pts;
    const cleanPass = passYds && passYds > 600 ? safeDiv(passYds) : passYds;
    const cleanRush = rushYds && rushYds > 450 ? safeDiv(rushYds) : rushYds;
    if (!cleanPass && !cleanRush && !cleanPts) return null;
    return {
      source: 'ESPN Oficial',
      gp: gp ? Math.round(gp) : null,
      ptsPG: cleanPts ? +cleanPts.toFixed(1) : null,
      passYdsPG: cleanPass ? +cleanPass.toFixed(1) : null,
      rushYdsPG: cleanRush ? +cleanRush.toFixed(1) : null,
    };
  }

  if (sport === 'nhl') {
    const goals = pickStat(map, ['avggoals', 'goals'], true);
    const shots = pickStat(map, ['shotspergame', 'shotstotal', 'shots'], true);
    const cleanG = goals && goals > 10 ? safeDiv(goals) : goals;
    const cleanS = shots && shots > 60 ? safeDiv(shots) : shots;
    if (!cleanG && !cleanS) return null;
    return {
      source: 'ESPN Oficial',
      gp: gp ? Math.round(gp) : null,
      goalsPG: cleanG ? +cleanG.toFixed(2) : null,
      shotsPG: cleanS ? +cleanS.toFixed(1) : null,
    };
  }

  return null;
}

// =========================================================================
// 1. REAL PER-TEAM STATS HYDRATOR (Controlled 6-Worker Pool + 6h Cache)
// =========================================================================
export async function hydrateRealTeamStats(matches, onProgress = () => {}) {
  loadTeamCacheFromStorage();

  // Select top priority matches across NBA, NFL, NHL, NCAAF, top NCAAB/NCAAW & top Soccer leagues
  const ELIGIBLE_SPORTS = new Set(['nba', 'nfl', 'nhl', 'ncaaf', 'ncaab', 'ncaaw', 'soccer']);
  const teamJobs = new Map();

  // First pass: attach any already-cached stats instantly (0 network cost!)
  for (const m of matches) {
    if (!ELIGIBLE_SPORTS.has(m.sport) || !m.leaguePath || m.leaguePath === 'soccer/all') continue;
    for (const side of ['home', 'away']) {
      const t = m[side];
      if (!t?.id) continue;
      const key = `${m.leaguePath}:${t.id}`;
      const cached = memTeamStats.get(key);
      if (cached && Date.now() - cached.ts < TEAM_CACHE_TTL_MS) {
        t.realStats = cached.stats;
      }
    }
  }

  // Second pass: queue uncached teams for priority matches (skip ESPN sub-leagues without /statistics endpoint!)
  const SKIP_STATS_PATHS = /(?:nba-development|basketball\/fiba|hockey\/.*college|winter-league|caribbean|college-baseball|football\/cfl|football\/ufl|rugby\/|volleyball\/|lacrosse\/|soccer\/all)/i;
  const prioritized = matches
    .filter((m) => ELIGIBLE_SPORTS.has(m.sport) && m.leaguePath && !SKIP_STATS_PATHS.test(m.leaguePath) && m.state !== 'post')
    .sort((a, b) => {
      const score = (x) =>
        (x.state === 'in' ? 40 : 0) +
        (['nba', 'nfl', 'nhl'].includes(x.sport) ? 30 : x.sport === 'soccer' && x.odds?.homeDec ? 24 : 14) +
        (x.analysis?.probPct || 50) * 0.2;
      return score(b) - score(a);
    });

  for (const m of prioritized) {
    if (teamJobs.size >= 72) break;
    for (const side of ['home', 'away']) {
      const t = m[side];
      if (!t?.id) continue;
      const key = `${m.leaguePath}:${t.id}`;
      if (memTeamStats.has(key) || teamJobs.has(key)) continue;
      teamJobs.set(key, { key, leaguePath: m.leaguePath, teamId: t.id, sport: m.sport });
      if (teamJobs.size >= 72) break;
    }
  }

  const jobs = Array.from(teamJobs.values());
  if (jobs.length) {
    onProgress(`Descargando estadísticas reales por equipo (0/${jobs.length})...`);
    let idx = 0;
    let done = 0;
    const workers = Array.from({ length: Math.min(6, jobs.length) }, async () => {
      while (idx < jobs.length) {
        const job = jobs[idx++];
        try {
          const url = `${ESPN_SITE}/${job.leaguePath}/teams/${job.teamId}/statistics`;
          const data = await fetchStatsJson(url, 7500);
          const profile = parseTeamStatsProfile(data, job.sport);
          memTeamStats.set(job.key, { ts: Date.now(), stats: profile });
        } catch {
          memTeamStats.set(job.key, { ts: Date.now(), stats: null });
        }
        done++;
        if (done % 12 === 0 || done === jobs.length) {
          onProgress(`Estadísticas reales por equipo (${done}/${jobs.length} equipos)...`);
        }
      }
    });
    await Promise.all(workers);
    saveTeamCacheToStorage();
  }

  // Final pass: bind hydrated stats onto all matches
  let hydratedMatches = 0;
  for (const m of matches) {
    if (!m.leaguePath || m.leaguePath === 'soccer/all') continue;
    const hRec = m.home?.id ? memTeamStats.get(`${m.leaguePath}:${m.home.id}`) : null;
    const aRec = m.away?.id ? memTeamStats.get(`${m.leaguePath}:${m.away.id}`) : null;
    if (hRec?.stats) m.home.realStats = hRec.stats;
    if (aRec?.stats) m.away.realStats = aRec.stats;
    if (m.home.realStats || m.away.realStats) hydratedMatches++;
  }

  return { hydratedMatches, fetchedTeams: jobs.length };
}

// =========================================================================
// 2. OWN 15-MINUTE LINE-MOVEMENT / SHARP STEAM TRACKER (localStorage)
// Detects real sharp-money moves even on leagues where ESPN hides open lines!
// =========================================================================
export function recordAndAnalyzeLineSnapshots(matches) {
  let snaps = {};
  try {
    const raw = localStorage.getItem(LINE_SNAPS_KEY);
    if (raw) snaps = JSON.parse(raw) || {};
  } catch {
    snaps = {};
  }

  const now = Date.now();
  // Prune snapshots older than 48h
  for (const k of Object.keys(snaps)) {
    if (!snaps[k]?.firstTs || now - snaps[k].firstTs > SNAP_RETENTION_MS) {
      delete snaps[k];
    }
  }

  let detectedMoves = 0;

  for (const m of matches) {
    if (m.state !== 'pre') continue;
    const favSide = m.analysis?.favSide;
    const favDec = favSide === 'home' ? m.odds?.homeDec : m.odds?.awayDec;
    const impProb = m.analysis?.marketProb;
    if (!favDec || !impProb) continue;

    const rec = snaps[m.uid];
    if (!rec) {
      snaps[m.uid] = {
        firstTs: now,
        lastTs: now,
        favSide,
        openDec: +favDec.toFixed(2),
        openProb: +impProb.toFixed(1),
        lastDec: +favDec.toFixed(2),
        lastProb: +impProb.toFixed(1),
      };
      continue;
    }

    // Only compare against same favorite side baseline
    if (rec.favSide === favSide) {
      const deltaProb = +(impProb - rec.openProb).toFixed(1);
      const minsElapsed = Math.max(1, Math.round((now - rec.firstTs) / 60000));
      rec.lastTs = now;
      rec.lastDec = +favDec.toFixed(2);
      rec.lastProb = +impProb.toFixed(1);

      if (Math.abs(deltaProb) >= 2.2) {
        detectedMoves++;
        const isFor = deltaProb > 0;
        const ownSteam = {
          type: isFor ? 'for' : 'against',
          deltaPct: deltaProb,
          openDec: rec.openDec,
          currDec: +favDec.toFixed(2),
          minsElapsed,
          source: 'Rastreador Propio',
          label: isFor
            ? `📈 Movimiento a favor +${deltaProb}% (${rec.openDec}x→${favDec.toFixed(2)}x en ${minsElapsed}m)`
            : `⚠️ Movimiento en contra ${deltaProb}% (${rec.openDec}x→${favDec.toFixed(2)}x en ${minsElapsed}m)`,
        };

        m.analysis.ownSteam = ownSteam;
        if (!m.analysis.steamSignal) {
          m.analysis.steamSignal = ownSteam;
          // Reflect detected own sharp steam directly in Bayesian Log-Odds!
          const logitShift = Math.max(-0.24, Math.min(0.20, deltaProb * 0.025));
          const adjP = bayesianLogitFuse([{ prob: m.analysis.probPct / 100, weight: 1.0 }], logitShift) * 100;
          m.analysis.probPct = +Math.max(50, Math.min(m.sport === 'nhl' ? 69.5 : 94.8, adjP)).toFixed(1);
          if (isFor) {
            m.analysis.reasons.unshift(ownSteam.label);
          } else {
            m.analysis.risks.unshift(ownSteam.label);
          }
        }
      }
    }
  }

  try {
    localStorage.setItem(LINE_SNAPS_KEY, JSON.stringify(snaps));
  } catch {
    // Ignore storage quota
  }

  return { trackedGames: Object.keys(snaps).length, detectedMoves };
}

// =========================================================================
// 3. EUROPEAN CUP CONGESTION / ROTATION + STUDENT-T BLOWOUT STAR-REST DETECTOR
// =========================================================================
const CONTINENTAL_LEAGUES = new Set([
  'uefa.champions',
  'uefa.europa',
  'uefa.europa.conf',
  'conmebol.libertadores',
  'conmebol.sudamericana',
  'concacaf.champions',
  'afc.champions',
  'caf.champions',
]);

export function detectScheduleAndBlowoutIntel(matches) {
  // Index every team's schedule across the 3-day window to detect multi-competition congestion
  const teamDates = new Map();
  for (const m of matches) {
    if (!m.dateISO) continue;
    const ms = new Date(m.dateISO).getTime();
    if (!Number.isFinite(ms)) continue;
    for (const side of ['home', 'away']) {
      const nm = String(m[side]?.name || '').toLowerCase().trim();
      if (!nm || nm.length < 3) continue;
      if (!teamDates.has(nm)) teamDates.set(nm, []);
      teamDates.get(nm).push({
        uid: m.uid,
        ms,
        leagueId: m.leagueId,
        leagueLabel: m.leagueLabel,
        isContinental: CONTINENTAL_LEAGUES.has(m.leagueId),
      });
    }
  }

  for (const m of matches) {
    // A) Student-t Exact Blowout Probability for Basketball (NBA, NCAAB, NCAAW)
    if (m.sport === 'nba' || m.sport === 'ncaab' || m.sport === 'ncaaw') {
      const absSpread =
        typeof m.odds?.spread === 'number'
          ? Math.abs(m.odds.spread)
          : Math.abs(m.analysis?.monteCarlo?.expMargin || 0);
      const sigma = m.sport === 'nba' ? 12.1 : m.sport === 'ncaab' ? 11.4 : 12.2;
      const threshold = m.sport === 'nba' ? 18 : 22;
      const tBlow = ((absSpread - threshold) / sigma) * 1.1832;
      const blowoutProbPct = +(studentTCDF(tBlow, 7) * 100).toFixed(1);

      // Expected starter minutes factor: when blowoutProb >= 30%, starters sit ~4–7 mins in Q4!
      const starterMinsFactor =
        blowoutProbPct >= 55
          ? 0.85
          : blowoutProbPct >= 40
          ? 0.90
          : blowoutProbPct >= 28
          ? 0.94
          : 1.0;

      m.analysis.blowoutIntel = {
        absSpread: +absSpread.toFixed(1),
        blowoutProbPct,
        starterMinsFactor,
        isHighRisk: blowoutProbPct >= 32,
        label:
          blowoutProbPct >= 32
            ? `🪑 Riesgo Paliza ${blowoutProbPct}% (titulares ~${Math.round(starterMinsFactor * 100)}% min)`
            : null,
      };
      if (blowoutProbPct >= 45 && !m.analysis.risks.some((r) => r.includes('Paliza'))) {
        m.analysis.risks.push(`🪑 Paliza probable (${blowoutProbPct}%): cuidado con Overs de estrellas en 4to cuarto`);
      }
    }

    // B) Soccer Continental Cup Congestion / Rotation Alert (plays continental match within 78h!)
    if (m.sport === 'soccer' && m.dateISO && !CONTINENTAL_LEAGUES.has(m.leagueId)) {
      const koMs = new Date(m.dateISO).getTime();
      const favNameKey = String(m.analysis?.favName || '').toLowerCase().trim();
      const favGames = teamDates.get(favNameKey) || [];
      const nearCup = favGames.find(
        (g) => g.uid !== m.uid && g.isContinental && Math.abs(g.ms - koMs) <= 78 * 3600 * 1000
      );
      if (nearCup) {
        const hrs = Math.round(Math.abs(nearCup.ms - koMs) / 3600000);
        const dirText = nearCup.ms > koMs ? `en ${hrs}h` : `hace ${hrs}h`;
        const note = `🔄 Rotación Europea (${m.analysis.favName}): juega ${nearCup.leagueLabel} ${dirText}`;
        m.analysis.rotationAlert = note;
        if (!m.analysis.risks.includes(note)) m.analysis.risks.unshift(note);
        // Modest conservative logit dampening (-0.14) against surprise league rotation!
        if (m.analysis.probPct < 88) {
          const adjP = bayesianLogitFuse([{ prob: m.analysis.probPct / 100, weight: 1.0 }], -0.14) * 100;
          m.analysis.probPct = +Math.max(50, adjP).toFixed(1);
        }
      }
    }
  }
}

// =========================================================================
// 4. EMPIRICAL BAYES SELF-CALIBRATION LOOP (Applies REAL 7-Day History Fit!)
// =========================================================================
export function applySelfCalibrationToMatches(matches, selfCalModel) {
  if (!selfCalModel) return { calibratedCount: 0 };

  let calibratedCount = 0;
  for (const m of matches) {
    if (!m.analysis || m.state === 'post') continue;

    // Prefer sport-specific empirical fit (if >= 8 verified games), else fall back to global fit (if >= 15 games)
    const sportFit = selfCalModel.bySport?.[m.sport];
    const activeFit =
      sportFit && sportFit.active && sportFit.n >= 8
        ? { ...sportFit, scope: m.sport.toUpperCase() }
        : selfCalModel.global?.active && selfCalModel.global.n >= 15
        ? { ...selfCalModel.global, scope: 'Global 7d' }
        : null;

    if (!activeFit) continue;

    const rawProbPct = m.analysis.rawUncalibratedProbPct ?? m.analysis.probPct;
    m.analysis.rawUncalibratedProbPct = rawProbPct;
    let calProbPct = applyTemperatureCalibration(rawProbPct, activeFit);
    // Respect sport volatility caps so NHL never exceeds 69.5% after calibration!
    if (m.sport === 'nhl') calProbPct = Math.min(calProbPct, 69.5);
    else if (m.sport === 'ncaaw' && m.analysis.marketProb === null) calProbPct = Math.min(calProbPct, 81.5);
    calProbPct = +Math.max(50, Math.min(94.8, calProbPct)).toFixed(1);
    const deltaPct = +(calProbPct - rawProbPct).toFixed(1);

    if (Math.abs(deltaPct) >= 0.4) {
      calibratedCount++;
      m.analysis.probPct = calProbPct;
      m.analysis.tier = getTier(calProbPct);
      // Keep recAction, confidence interval [probLow, probHigh], and EV 100% synchronized with calibrated probPct!
      const favNm = m.analysis.favName || 'Favorito';
      if (calProbPct >= 85) {
        m.analysis.recAction = m.sport === 'soccer' ? `Gana ${favNm} (PA 90')` : m.sport === 'tennis' ? `Gana ${favNm}` : `Gana ${favNm} (ML / PA)`;
      } else if (calProbPct >= 75) {
        m.analysis.recAction = m.sport === 'soccer' ? `Gana ${favNm} (PA)` : `Gana ${favNm}`;
      } else if (calProbPct >= 70) {
        m.analysis.recAction = `Lean Sólido: ${favNm}`;
      } else if (m.analysis.bestAltMarket) {
        m.analysis.recAction = m.analysis.bestAltMarket.label;
      } else {
        m.analysis.recAction = `Ventaja Estadística: ${favNm}`;
      }
      if (typeof m.analysis.probLow === 'number' && typeof m.analysis.probHigh === 'number') {
        const hw = Math.max(2.0, (m.analysis.probHigh - m.analysis.probLow) / 2);
        m.analysis.probLow = +Math.max(5.0, calProbPct - hw).toFixed(1);
        m.analysis.probHigh = +Math.min(98.5, calProbPct + hw).toFixed(1);
      }
      const entPenalty = 1 - (m.analysis.entropy?.bits ?? 0.5) * 0.35;
      m.analysis.ev = computeEVandKelly(calProbPct, m.analysis.estOdds, APP_CONFIG.defaultBankroll, 0.25, entPenalty);
      m.analysis.fairOdds = m.analysis.ev.fairOdds;
      m.analysis.calibrationInfo = {
        rawProbPct,
        calProbPct,
        deltaPct,
        tempT: activeFit.T,
        bias: activeFit.bias,
        sampleN: activeFit.n,
        scope: activeFit.scope,
        label: `🎯 Ajuste histórico ${activeFit.scope} (${deltaPct > 0 ? '+' : ''}${deltaPct}%)`,
      };
    }
  }
  return { calibratedCount };
}
