// SportIQ 24/7 v7 ULTRA — Global Multi-Sport Ingestion (57 Priority Leagues + Worldwide soccer/all Sweep),
// Live In-Game Telemetry (xG, eFG%, TS%, Pace, Situation), Sharp Steam/RLM & Universal Super-Inteligencia

import {
  LEAGUES,
  APP_CONFIG,
  HIGH_ALTITUDE_CITIES,
  INDOOR_SPORTS,
  resolveSoccerLeagueMeta,
  getTier,
  americanToDecimal,
  vigFreeProbs,
  getDateYYYYMMDD,
  formatLocalTime,
} from './config.js';
import {
  bayesianLogitFuse,
  logitToProb,
  normalCDF,
  negBinomOverProb,
  studentTCDF,
  spreadToWinProb,
  pointsOverProb,
  dixonColesSoccerMatrix,
  tennisMarkovModel,
  computeEVandKelly,
  normalizeSearchText,
} from './math.js';
import {
  pct,
  shannonEntropy,
  runMonteCarloMatch,
  computeAtmosphericPhysics,
  computeBiomechanicalProfile,
  buildTacticalDecisions,
  computeLiveMatchIntelligence,
} from './physics.js';
import { computeOmnisportIntelligence } from './intelligence.js';
import { computeAdjustedEfficiencyMatchup } from './kenpom_engine.js';
import { fetchBulkStandings, hydrateNhlGoalies, extractMlbProbablePitcher } from './specialized.js';
import { runDeepMatchSimulation10k } from './simulator.js';
import { fetchMatchWeather } from './weather.js';
import {
  hydrateRealTeamStats,
  recordAndAnalyzeLineSnapshots,
  detectScheduleAndBlowoutIntel,
  applySelfCalibrationToMatches,
} from './quant_intel.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';

// Empirical league aggressiveness factor for cards/corners gating (avoids firing cards on ultra-clean leagues)
const LEAGUE_CARD_PROFILE = {
  'conmebol.libertadores': 1.25,
  'conmebol.sudamericana': 1.22,
  'mex.1': 1.18,
  'esp.1': 1.16,
  'arg.1': 1.22,
  'bra.1': 1.16,
  'col.1': 1.20,
  'chi.1': 1.18,
  'ita.1': 1.10,
  'por.1': 1.15,
  'tur.1': 1.17,
  'bel.1': 1.06,
  'aus.1': 1.04,
  'sco.1': 1.02,
  'uefa.champions': 1.06,
  'uefa.europa': 1.08,
  'uefa.europa.conf': 1.08,
  'eng.1': 0.98,
  'eng.2': 1.00,
  'eng.3': 0.96,
  'eng.4': 0.95,
  'ger.1': 0.96,
  'fra.1': 0.98,
  'ned.1': 0.82, // Eredivisie historically lower card counts
  'usa.1': 0.88, // MLS moderate-low cards
  'sau.1': 0.92,
};

// V37: Team-differentiated soccer intensity helper (eliminates flat 72.7%-73.9% cards & identical corners in main table!)
function computeSoccerMatchTempoModifiers(match, poisson, probPct, omnisport) {
  const hSt = match.home?.standing || {};
  const aSt = match.away?.standing || {};
  const hPF = Number(hSt.avgPF || 1.35);
  const aPF = Number(aSt.avgPF || 1.2);
  const hPA = Number(hSt.avgPA || 1.25);
  const aPA = Number(aSt.avgPA || 1.35);
  const rankH = Number(hSt.rank || 10);
  const rankA = Number(aSt.rank || 10);
  const rankGap = Math.abs(rankH - rankA);
  const isParity = probPct < 60;
  const isRelegationBattle = rankH >= 14 && rankA >= 14;
  const isTopClash = rankH <= 5 && rankA <= 5;
  const isDerby = Boolean(omnisport?.isDerby);

  // Corner modifier: high attacking volume & big home favorites attacking low blocks generate more corners
  const attackTempo = ((hPF + aPF) - 2.55) * 0.85;
  const siegeBoost = probPct >= 72 ? 0.65 : probPct >= 62 ? 0.25 : -0.15;
  const defOpenness = ((hPA + aPA) - 2.6) * 0.45;
  const cornerAdj = Math.max(-1.8, Math.min(2.4, attackTempo + siegeBoost + defOpenness));

  // Card modifier: tight parity, relegation battles, top clashes & derbies produce significantly more yellows;
  // heavy lopsided blowouts in clean leagues produce far fewer cards!
  let cardAdj = 0;
  if (isDerby) cardAdj += 0.95;
  if (isRelegationBattle) cardAdj += 0.55;
  else if (isTopClash) cardAdj += 0.45;
  if (isParity) cardAdj += 0.38;
  else if (probPct >= 76) cardAdj -= 0.55;
  else if (probPct >= 68) cardAdj -= 0.25;
  if (rankGap <= 3) cardAdj += 0.22;
  else if (rankGap >= 11) cardAdj -= 0.30;
  // Defensive grind (low expected goals + tight odds) increases tactical fouls
  if ((poisson?.expectedTotal || 2.5) <= 2.25 && isParity) cardAdj += 0.30;
  cardAdj = Math.max(-1.15, Math.min(1.65, cardAdj));

  return { cornerAdj: +cornerAdj.toFixed(2), cardAdj: +cardAdj.toFixed(2), isRelegationBattle, isTopClash };
}

let hasLocalProxy = false;

export async function detectLocalProxy() {
  if (location.protocol === 'file:' || (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost')) {
    hasLocalProxy = false;
    return false;
  }
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    hasLocalProxy = res.ok;
  } catch {
    hasLocalProxy = false;
  }
  return hasLocalProxy;
}

// Controlled Concurrency Pool — prevents browser socket-queue starvation & ESPN CDN throttling on Netlify/mobile!
async function runPool(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const runWorker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      try {
        results[idx] = await workerFn(items[idx], idx);
      } catch {
        results[idx] = null;
      }
    }
  };
  const workers = [];
  const count = Math.min(Math.max(1, concurrency), items.length);
  for (let i = 0; i < count; i++) workers.push(runWorker());
  await Promise.all(workers);
  return results;
}

const isVercelPublicHost = () =>
  location.protocol === 'https:' &&
  location.hostname !== '127.0.0.1' &&
  location.hostname !== 'localhost' &&
  !location.hostname.endsWith('netlify.app');

async function fetchJSON(url, timeoutMs = 14000, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      if (hasLocalProxy && !url.startsWith('/api/')) {
        try {
          const res2 = await fetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
          if (res2.ok) return await res2.json();
        } catch {
          // Fall through to retry
        }
      } else if (isVercelPublicHost() && /^https:\/\/site(\.web)?\.api\.espn\.com\//.test(url)) {
        try {
          const res2 = await fetch(`/api/espn?url=${encodeURIComponent(url)}`);
          if (res2.ok) return await res2.json();
        } catch {
          // Fall through to retry
        }
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 320 + attempt * 300));
        continue;
      }
      throw err;
    }
  }
}

function parseRecord(recStr) {
  if (!recStr || typeof recStr !== 'string') return null;
  const nums = recStr.split('-').map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
  if (nums.length < 2) return null;
  const w = nums[0];
  const l = nums[1];
  const d = nums[2] || 0;
  const total = w + l + d;
  if (total === 0) return null;
  const rawPts = w + d * 0.38;
  const smoothedWinPct = (rawPts + 2.0) / (total + 4.0);
  return {
    w, l, d, total,
    winPct: smoothedWinPct,
    rawWinPct: rawPts / total,
    rawPctDisplay: pct(w, total, 1),
  };
}

function parseFormString(form) {
  if (!form || typeof form !== 'string') return null;
  const chars = form.toUpperCase().replace(/[^WLD]/g, '').split('');
  if (!chars.length) return null;
  let pts = 0;
  let wSum = 0;
  let w = 0, d = 0, l = 0;
  chars.forEach((c, idx) => {
    const weight = 0.7 + (idx / Math.max(1, chars.length - 1)) * 0.6;
    wSum += weight;
    if (c === 'W') { pts += 1.0 * weight; w++; }
    else if (c === 'D') { pts += 0.35 * weight; d++; }
    else { l++; }
  });
  return {
    raw: chars.join(''),
    w, d, l,
    games: chars.length,
    pct: pts / Math.max(0.01, wSum),
  };
}

async function fetchLeagueInjuries(path) {
  const map = new Map();
  const extractId = (ath) => {
    if (ath?.id && /^\d+$/.test(String(ath.id))) return String(ath.id);
    const u = String(ath?.uid || '').match(/~a:(\d+)/);
    if (u) return u[1];
    for (const lk of ath?.links || []) {
      const m = String(lk?.href || '').match(/\/id\/(\d+)\b/);
      if (m) return m[1];
    }
    return '';
  };
  try {
    const data = await fetchJSON(`${ESPN_SITE}/${path}/injuries`, 9000);
    for (const teamBlock of data.injuries || []) {
      const tid = String(teamBlock.id || teamBlock.team?.id || '');
      if (!tid) continue;
      const list = (teamBlock.injuries || []).map((inj) => ({
        id: extractId(inj.athlete),
        name: inj.athlete?.displayName || 'Jugador',
        pos: inj.athlete?.position?.abbreviation || '',
        headshot: inj.athlete?.headshot?.href || '',
        status: inj.status || 'Day-To-Day',
        dateISO: inj.date || '',
        bodyPart: [inj.details?.side, inj.details?.type, inj.details?.detail].filter(Boolean).join(' '),
        returnDate: inj.details?.returnDate || '',
        shortComment: inj.shortComment || '',
        detail: inj.shortComment || inj.longComment || inj.details?.type || '',
      }));
      map.set(tid, list);
    }
  } catch {
    // Non-fatal
  }
  return map;
}

async function fetchTennisRankings() {
  const map = new Map();
  await Promise.allSettled(
    ['tennis/atp', 'tennis/wta'].map(async (p) => {
      try {
        const data = await fetchJSON(`${ESPN_SITE}/${p}/rankings`, 9000);
        for (const rBlock of data.rankings || []) {
          for (const row of rBlock.ranks || []) {
            const rank = row.current;
            const id = String(row.athlete?.id || '');
            const name = (row.athlete?.displayName || '').toLowerCase();
            if (rank) {
              if (id) map.set(id, rank);
              if (name) map.set(name, rank);
            }
          }
        }
      } catch {
        // Non-fatal
      }
    })
  );
  return map;
}

async function fetchYesterdayTeamIds() {
  const b2bSet = new Set();
  const yest = getDateYYYYMMDD(-1);
  const queries = [
    { p: 'basketball/nba', q: '' },
    { p: 'hockey/nhl', q: '' },
    { p: 'basketball/mens-college-basketball', q: '&groups=50&limit=400' },
    { p: 'basketball/womens-college-basketball', q: '&groups=50&limit=400' },
    { p: 'baseball/mlb', q: '' },
  ];
  await Promise.allSettled(
    queries.map(async ({ p, q }) => {
      try {
        const data = await fetchJSON(`${ESPN_SITE}/${p}/scoreboard?dates=${yest}${q}`, 8000);
        for (const ev of data.events || []) {
          for (const comp of ev.competitions || []) {
            for (const c of comp.competitors || []) {
              const tid = String(c.team?.id || c.id || '');
              if (tid) b2bSet.add(`${p}:${tid}`);
            }
          }
        }
      } catch {
        // Ignore
      }
    })
  );
  return b2bSet;
}

// Extract real-time scoreboard statistics map from ESPN competitor (live box score & team metrics)
function extractStatsMap(competitor) {
  const map = {};
  for (const s of competitor?.statistics || []) {
    const k = String(s.name || s.abbreviation || '').toLowerCase();
    if (!k) continue;
    map[k] = s.displayValue ?? s.value ?? '';
  }
  return map;
}

function extractTopLeaders(competitor) {
  const out = [];
  for (const cat of competitor?.leaders || []) {
    const top = cat.leaders?.[0];
    if (!top?.athlete) continue;
    const catShort = cat.shortDisplayName || cat.abbreviation || cat.name || '';
    if (/^rat$/i.test(catShort)) continue;
    out.push({
      cat: catShort,
      id: top.athlete.id ? String(top.athlete.id) : '',
      name: top.athlete.shortName || top.athlete.displayName || '',
      fullName: top.athlete.displayName || top.athlete.shortName || '',
      pos: top.athlete.position?.abbreviation || '',
      headshot: top.athlete.headshot?.href || '',
      val: top.displayValue ?? String(top.value ?? ''),
    });
    if (out.length >= 3) break;
  }
  return out;
}

function extractLiveCurrentOdds(oddsObj) {
  const safeML = (val) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string' && /off|even/i.test(val)) return /even/i.test(val) ? 2.0 : null;
    return americanToDecimal(val);
  };
  const hDec = safeML(oddsObj?.moneyline?.home?.current?.odds);
  const aDec = safeML(oddsObj?.moneyline?.away?.current?.odds);
  const dDec = safeML(oddsObj?.moneyline?.draw?.current?.odds);
  const totalCur = parseLineNum(oddsObj?.total?.over?.current?.line);
  const spreadCur = parseLineNum(oddsObj?.pointSpread?.home?.current?.line);
  if (!hDec && !aDec && totalCur === null && spreadCur === null) return null;
  return { homeDec: hDec, awayDec: aDec, drawDec: dDec, totalLine: totalCur, spreadLine: spreadCur };
}

function extractSituation(comp) {
  const sit = comp?.situation;
  if (!sit) return null;
  const prob = sit.lastPlay?.probability;
  return {
    downDistanceText: sit.shortDownDistanceText || sit.downDistanceText || '',
    possessionText: sit.possessionText || '',
    isRedZone: Boolean(sit.isRedZone),
    lastPlayText: sit.lastPlay?.text || '',
    espnHomeWinPct: typeof prob?.homeWinPercentage === 'number' ? +(prob.homeWinPercentage * 100).toFixed(1) : null,
    secondsLeft: typeof prob?.secondsLeft === 'number' ? prob.secondsLeft : null,
  };
}

function extractSoccerDetails(comp) {
  const out = [];
  for (const d of comp?.details || []) {
    out.push({
      clock: d.clock?.displayValue || '',
      teamId: String(d.team?.id || ''),
      isGoal: Boolean(d.scoringPlay),
      isRed: Boolean(d.redCard),
      isYellow: Boolean(d.yellowCard),
      player: d.athletesInvolved?.[0]?.shortName || d.athletesInvolved?.[0]?.displayName || '',
      type: d.type?.text || '',
    });
  }
  return out;
}

function lookupCityElevation(city) {
  if (!city) return 0;
  const low = String(city).toLowerCase().trim();
  for (const [k, v] of Object.entries(HIGH_ALTITUDE_CITIES)) {
    if (low.includes(k)) return v;
  }
  return 0;
}

// =========================================================================
// V6 "SEE THE INVISIBLE" #1: STAR-PLAYER WEIGHTED INJURY SCORER
// =========================================================================
function extractLeaderNames(competitor) {
  const names = new Set();
  for (const cat of competitor?.leaders || []) {
    for (const ld of cat.leaders || []) {
      const nm = normalizeSearchText(ld.athlete?.displayName || ld.athlete?.shortName || '');
      if (nm.length >= 4) names.add(nm);
    }
  }
  return Array.from(names);
}

function scoreTeamInjuryImpact(injuries, leaderNames = [], sport = 'nba') {
  let score = 0;
  let outCount = 0;
  const starOut = [];
  const keyPositions = new Set(sport === 'nfl' ? ['QB', 'WR', 'RB', 'EDGE', 'CB'] : sport === 'soccer' ? ['GK', 'F', 'FW', 'ST', 'M', 'MF'] : ['PG', 'SG', 'SF', 'PF', 'C', 'G']);

  for (const inj of injuries || []) {
    const isOut = /out|injured|ir\b|suspended|ruled out/i.test(inj.status || '');
    const isDoubt = /doubtful|questionable|day-to-day|dtd/i.test(inj.status || '');
    if (!isOut && !isDoubt) continue;
    if (isOut) outCount++;

    const normName = normalizeSearchText(inj.name);
    const detailTxt = `${inj.detail || ''} ${inj.shortComment || ''}`;
    const isBackupNote = /\b(backup|reserve|third-string|second-string|practice squad|suplente|emergenc)\b/i.test(detailTxt);
    const isTeamLeader = leaderNames.some((ln) => ln && (normName.includes(ln) || ln.includes(normName)));
    const isStarComment =
      !isBackupNote &&
      /\b(all-star|mvp|pro bowl|franchise|leading scorer|starting qb|starting quarterback|starting goalkeeper|starting pitcher|captain|ace)\b/i.test(detailTxt);
    const isKeyPos = keyPositions.has(String(inj.pos || '').toUpperCase());

    let w = 0.75; // bench player baseline
    if (isTeamLeader || isStarComment) {
      w = 3.0;
      if (isOut) starOut.push(inj.name);
    } else if (isKeyPos) {
      w = 1.35;
    }

    if (!isOut) w *= 0.45; // Questionable / DTD discounted
    score += w;
  }

  // Cumulative rotation depletion (e.g. 4+ rotation players out hurts bench units like Knicks/Bulls!)
  if (outCount >= 4) score += 1.4;
  else if (outCount >= 3) score += 0.65;

  return {
    impactScore: +score.toFixed(2),
    outCount,
    starOut,
  };
}

// =========================================================================
// V6 "SEE THE INVISIBLE" #2: SHARP LINE MOVEMENT (OPEN vs CLOSE / STEAM)
// =========================================================================
function parseLineNum(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const n = parseFloat(val.replace(/[^\d.+-]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function extractSharpLineMovement(oddsObj) {
  const openH = americanToDecimal(oddsObj?.moneyline?.home?.open?.odds);
  const openA = americanToDecimal(oddsObj?.moneyline?.away?.open?.odds);
  const openD = americanToDecimal(oddsObj?.moneyline?.draw?.open?.odds);

  const currH = americanToDecimal(oddsObj?.homeTeamOdds?.moneyLine ?? oddsObj?.moneyline?.home?.close?.odds);
  const currA = americanToDecimal(oddsObj?.awayTeamOdds?.moneyLine ?? oddsObj?.moneyline?.away?.close?.odds);
  const currD = americanToDecimal(oddsObj?.drawOdds?.moneyLine ?? oddsObj?.moneyline?.draw?.close?.odds);

  const openSpread = parseLineNum(oddsObj?.pointSpread?.home?.open?.line);
  const currSpread = parseLineNum(oddsObj?.pointSpread?.home?.close?.line ?? oddsObj?.spread);
  const spreadShift = openSpread !== null && currSpread !== null ? +(currSpread - openSpread).toFixed(1) : null;

  const openTotal = parseLineNum(oddsObj?.total?.over?.open?.line);
  const currTotal = parseLineNum(oddsObj?.total?.over?.close?.line ?? oddsObj?.overUnder);
  const totalShift = openTotal !== null && currTotal !== null ? +(currTotal - openTotal).toFixed(1) : null;

  const openVF = vigFreeProbs(openH, openA, openD);
  const currVF = vigFreeProbs(currH, currA, currD);

  let homeShiftPct = null;
  let awayShiftPct = null;
  if (openVF && currVF) {
    homeShiftPct = +(currVF.probA - openVF.probA).toFixed(1);
    awayShiftPct = +(currVF.probB - openVF.probB).toFixed(1);
  }

  return {
    openHomeProb: openVF?.probA ?? null,
    openAwayProb: openVF?.probB ?? null,
    homeShiftPct,
    awayShiftPct,
    openSpread,
    currSpread,
    spreadShift,
    openTotal,
    currTotal,
    totalShift,
  };
}

function parseTeamEvent(ev, league, dayKey, injuriesMap, b2bSet, leagueStandingsMap = null) {
  const comp = ev.competitions?.[0];
  if (!comp) return null;
  const competitors = comp.competitors || [];
  if (competitors.length < 2) return null;

  const home = competitors.find((c) => c.homeAway === 'home') || competitors[0];
  const away = competitors.find((c) => c.homeAway === 'away') || competitors[1];

  const statusObj = comp.status || ev.status || {};
  const statusTypeName = String(statusObj.type?.name || '');
  const state = statusObj.type?.state || 'pre';
  const statusDetail = statusObj.type?.shortDetail || statusObj.type?.description || '';

  // CRITICAL ANTI-ZOMBIE GATE v31: NEVER ingest Canceled, Postponed, Suspended or Abandoned fixtures!
  if (/cancel|postpon|suspend|abandon|forfeit/i.test(`${statusTypeName} ${statusDetail}`)) {
    return null;
  }

  // Derive accurate CDMX dayKey from actual kickoff ISO & strictly purge old offseason/zombie events!
  let resolvedDayKey = dayKey;
  const isoDate = comp.date || ev.date;
  const koMs = isoDate ? new Date(isoDate).getTime() : NaN;
  const nowMs = Date.now();

  if (Number.isFinite(koMs)) {
    // 1) Purge zombie "pre" events already >2.5h in the past (e.g. Jan 2025 winter baseball left stuck as "pre"!)
    //    AND far-future offseason schedules >6.5 days away!
    if (state === 'pre' && (koMs < nowMs - 2.5 * 3600 * 1000 || koMs > nowMs + 6.5 * 86400 * 1000)) {
      return null;
    }
    // 2) Purge stale "post" finished games older than 36h (e.g. March/June/Sep/Nov offseason finals!) or future-dated!
    if (state === 'post' && (koMs < nowMs - 36 * 3600 * 1000 || koMs > nowMs + 2 * 3600 * 1000)) {
      return null;
    }
    // 3) Purge stuck zombie "in" games whose kickoff was >14h ago!
    if (state === 'in' && koMs < nowMs - 14 * 3600 * 1000) {
      return null;
    }
  }

  if (state === 'in') {
    resolvedDayKey = 'today';
  } else if (isoDate && Number.isFinite(koMs)) {
    try {
      const dParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_CONFIG.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date(isoDate));
      const ymd = `${dParts.find((p) => p.type === 'year').value}${dParts.find((p) => p.type === 'month').value}${dParts.find((p) => p.type === 'day').value}`;
      if (ymd === getDateYYYYMMDD(0)) resolvedDayKey = 'today';
      else if (ymd === getDateYYYYMMDD(1)) resolvedDayKey = 'tomorrow';
      else if (ymd === getDateYYYYMMDD(2)) resolvedDayKey = 'day2';
      else if (ymd === getDateYYYYMMDD(-1)) resolvedDayKey = 'yesterday';
      else if (ymd === getDateYYYYMMDD(3) || ymd === getDateYYYYMMDD(4) || ymd === getDateYYYYMMDD(5) || ymd === getDateYYYYMMDD(6)) resolvedDayKey = 'week';
      else if (state === 'pre' && koMs > nowMs) resolvedDayKey = 'week';
      else resolvedDayKey = 'past';
    } catch {
      resolvedDayKey = state === 'post' ? 'past' : dayKey;
    }
  }

  const oddsObj = comp.odds?.[0] || {};
  let homeDec = null;
  let awayDec = null;
  let drawDec = null;

  const hML = oddsObj.homeTeamOdds?.moneyLine ?? oddsObj.moneyline?.home?.close?.odds ?? oddsObj.moneyline?.home?.open?.odds;
  const aML = oddsObj.awayTeamOdds?.moneyLine ?? oddsObj.moneyline?.away?.close?.odds ?? oddsObj.moneyline?.away?.open?.odds;
  const dML = oddsObj.drawOdds?.moneyLine ?? oddsObj.moneyline?.draw?.close?.odds ?? oddsObj.moneyline?.draw?.open?.odds;

  if (hML) homeDec = americanToDecimal(hML);
  if (aML) awayDec = americanToDecimal(aML);
  if (dML) drawDec = americanToDecimal(dML);

  const spread = typeof oddsObj.spread === 'number' ? oddsObj.spread : null;
  const overUnder = typeof oddsObj.overUnder === 'number' ? oddsObj.overUnder : null;
  const lineMovement = extractSharpLineMovement(oddsObj);
  const liveCurrent = extractLiveCurrentOdds(oddsObj);
  const situation = extractSituation(comp);
  const liveDetails = league.sport === 'soccer' ? extractSoccerDetails(comp) : [];

  const broadcasts = (comp.broadcasts || [])
    .flatMap((b) => b.names || [])
    .filter(Boolean)
    .slice(0, 3)
    .join(' / ');

  const extractRecs = (c) => {
    const recs = c.records || [];
    const total = recs.find((r) => r.type === 'total' || r.name === 'overall')?.summary || recs[0]?.summary || '';
    const homeRec = recs.find((r) => r.type === 'home')?.summary || '';
    const awayRec = recs.find((r) => r.type === 'road' || r.type === 'away')?.summary || '';
    return { total, home: homeRec, away: awayRec };
  };

  const homeRecs = extractRecs(home);
  const awayRecs = extractRecs(away);

  const homeId = String(home.team?.id || home.id || '');
  const awayId = String(away.team?.id || away.id || '');

  const homeInj = injuriesMap.get(homeId) || [];
  const awayInj = injuriesMap.get(awayId) || [];

  const homeLeaders = extractLeaderNames(home);
  const awayLeaders = extractLeaderNames(away);
  const homeTopLeaders = extractTopLeaders(home);
  const awayTopLeaders = extractTopLeaders(away);
  const homeStatsMap = extractStatsMap(home);
  const awayStatsMap = extractStatsMap(away);
  const homeLinescores = (home.linescores || []).map((ls) => Number(ls.value ?? ls.displayValue ?? 0));
  const awayLinescores = (away.linescores || []).map((ls) => Number(ls.value ?? ls.displayValue ?? 0));

  // CRITICAL FIX v28: Only flag B2B on TODAY's matches! Yesterday's scoreboard must NEVER mark tomorrow/+2d games as B2B!
  const isTodayGame = resolvedDayKey === 'today';
  const homeB2B = isTodayGame && b2bSet.has(`${league.path}:${homeId}`);
  const awayB2B = isTodayGame && b2bSet.has(`${league.path}:${awayId}`);
  const homeStanding = leagueStandingsMap?.get(homeId) || null;
  const awayStanding = leagueStandingsMap?.get(awayId) || null;
  const homePitcher = league.sport === 'mlb' ? extractMlbProbablePitcher(home) : null;
  const awayPitcher = league.sport === 'mlb' ? extractMlbProbablePitcher(away) : null;

  const venueObj = comp.venue || {};
  const venue = {
    name: venueObj.fullName || venueObj.shortName || 'Estadio por confirmar',
    city: venueObj.address?.city || '',
    state: venueObj.address?.state || '',
    country: venueObj.address?.country || '',
    indoor: Boolean(venueObj.indoor),
    neutral: Boolean(comp.neutralSite),
  };

  const match = {
    uid: `${league.id}_${ev.id}`,
    espnEventId: String(ev.id),
    leagueId: league.id,
    leagueLabel: league.label,
    leaguePath: league.path,
    sport: league.sport,
    emoji: league.emoji,
    dayKey: resolvedDayKey,
    dateISO: comp.date || ev.date,
    timeLocal: formatLocalTime(comp.date || ev.date),
    state,
    statusDetail,
    liveClock: statusObj.displayClock || '',
    livePeriod: statusObj.period || 0,
    situation,
    liveDetails,
    broadcast: broadcasts,
    venue,
    home: {
      id: homeId,
      name: home.team?.shortDisplayName || home.team?.displayName || 'Local',
      fullName: home.team?.displayName || 'Local',
      abbr: home.team?.abbreviation || '',
      logo: home.team?.logo || '',
      score: home.score ?? '',
      linescores: homeLinescores,
      statsMap: homeStatsMap,
      topLeaders: homeTopLeaders,
      rank: home.curatedRank?.current && home.curatedRank.current <= 25 ? home.curatedRank.current : null,
      record: homeRecs.total,
      splitRecord: homeRecs.home,
      form: home.form || '',
      injuries: homeInj,
      leaderNames: homeLeaders,
      standing: homeStanding,
      pitcher: homePitcher,
      isB2B: homeB2B,
      oddsDec: homeDec,
    },
    away: {
      id: awayId,
      name: away.team?.shortDisplayName || away.team?.displayName || 'Visitante',
      fullName: away.team?.displayName || 'Visitante',
      abbr: away.team?.abbreviation || '',
      logo: away.team?.logo || '',
      score: away.score ?? '',
      linescores: awayLinescores,
      statsMap: awayStatsMap,
      topLeaders: awayTopLeaders,
      rank: away.curatedRank?.current && away.curatedRank.current <= 25 ? away.curatedRank.current : null,
      record: awayRecs.total,
      splitRecord: awayRecs.away,
      form: away.form || '',
      injuries: awayInj,
      leaderNames: awayLeaders,
      standing: awayStanding,
      pitcher: awayPitcher,
      isB2B: awayB2B,
      oddsDec: awayDec,
    },
    odds: {
      provider: oddsObj.provider?.name || '',
      homeDec,
      awayDec,
      drawDec,
      spread,
      overUnder,
      details: oddsObj.details || '',
      lineMovement,
      liveCurrent,
    },
    weather: null,
  };

  return analyzeMatch(match);
}

function parseTennisEvents(data, league, dayKey, targetYYYYMMDD, tennisRankings) {
  const results = [];
  for (const tourney of data.events || []) {
    const tName = tourney.name || league.label;
    const tVenue = tourney.venue || {};
    const groupings = tourney.groupings || [];
    const allComps = [];

    if (groupings.length) {
      for (const g of groupings) {
        const gSlug = (g.grouping?.slug || '').toLowerCase();
        if (gSlug.includes('double') || gSlug.includes('mixed')) continue;
        for (const c of g.competitions || []) {
          allComps.push({ comp: c, groupName: g.grouping?.displayName || '' });
        }
      }
    } else {
      for (const c of tourney.competitions || []) {
        allComps.push({ comp: c, groupName: '' });
      }
    }

    for (const { comp, groupName } of allComps) {
      const statusObj = comp.status || {};
      const state = statusObj.type?.state || 'pre';
      const compDate = comp.date || comp.startDate || tourney.date;
      // CRITICAL: NEVER drop a LIVE ('in') tennis match due to cross-midnight date difference!
      if (compDate && state !== 'in') {
        const dParts = new Intl.DateTimeFormat('en-CA', {
          timeZone: APP_CONFIG.timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).formatToParts(new Date(compDate));
        const ymd = `${dParts.find((p) => p.type === 'year').value}${dParts.find((p) => p.type === 'month').value}${dParts.find((p) => p.type === 'day').value}`;
        if (ymd !== targetYYYYMMDD) continue;
      }

      const competitors = comp.competitors || [];
      if (competitors.length < 2) continue;

      const p1 = competitors[0];
      const p2 = competitors[1];
      const name1 = p1.athlete?.displayName || p1.athlete?.shortName || 'Jugador 1';
      const name2 = p2.athlete?.displayName || p2.athlete?.shortName || 'Jugador 2';
      if (name1 === 'TBD' || name2 === 'TBD') continue;

      const id1 = String(p1.athlete?.id || p1.id || '');
      const id2 = String(p2.athlete?.id || p2.id || '');

      const rank1 = tennisRankings.get(id1) || tennisRankings.get(name1.toLowerCase()) || p1.curatedRank?.current || null;
      const rank2 = tennisRankings.get(id2) || tennisRankings.get(name2.toLowerCase()) || p2.curatedRank?.current || null;

      const oddsObj = comp.odds?.[0] || {};
      const dec1 = oddsObj.homeTeamOdds?.moneyLine ? americanToDecimal(oddsObj.homeTeamOdds.moneyLine) : null;
      const dec2 = oddsObj.awayTeamOdds?.moneyLine ? americanToDecimal(oddsObj.awayTeamOdds.moneyLine) : null;

      const statusDetail = statusObj.type?.shortDetail || comp.round?.displayName || '';

      const surfaceRaw = (comp.surface?.displayName || tourney.surface?.displayName || tName).toLowerCase();
      const isIndoor = surfaceRaw.includes('indoor') || tName.toLowerCase().includes('limoges') || tName.toLowerCase().includes('guanzate') || tName.toLowerCase().includes('indoor');
      const surfaceLabel = surfaceRaw.includes('clay')
        ? 'Arcilla'
        : surfaceRaw.includes('grass')
        ? 'Hierba'
        : isIndoor
        ? 'Dura Techada (Indoor)'
        : 'Pista Dura';

      const setsScore = (c) => (c.linescores || []).map((ls) => ls.value).join(' ');
      const setsArr = (c) => (c.linescores || []).map((ls) => Number(ls.value ?? 0));

      const match = {
        uid: `${league.id}_${tourney.id}_${comp.id}`,
        espnEventId: String(tourney.id),
        compId: String(comp.id),
        leagueId: league.id,
        leagueLabel: `${tName}${comp.round?.displayName ? ' · ' + comp.round.displayName : ''}`,
        leaguePath: league.path,
        sport: 'tennis',
        emoji: '🎾',
        dayKey: state === 'in' ? 'today' : dayKey,
        dateISO: compDate,
        timeLocal: formatLocalTime(compDate),
        state,
        statusDetail,
        liveClock: statusObj.displayClock || '',
        livePeriod: statusObj.period || 0,
        situation: null,
        liveDetails: [],
        broadcast: '',
        surface: surfaceLabel,
        venue: {
          name: tVenue.fullName || tName,
          city: tVenue.address?.city || tName.split(' ').pop() || '',
          country: tVenue.address?.country || '',
          indoor: isIndoor,
          neutral: true,
        },
        home: {
          id: id1,
          name: name1,
          fullName: name1,
          abbr: p1.athlete?.flag?.alt || '',
          logo: p1.athlete?.flag?.href || '',
          score: setsScore(p1),
          linescores: setsArr(p1),
          statsMap: extractStatsMap(p1),
          topLeaders: [],
          rank: rank1,
          seed: p1.seed || null,
          record: rank1 ? `Ranking #${rank1}` : 'Sin ranking Top 200',
          splitRecord: p1.seed ? `Sembrado #${p1.seed}` : '',
          form: '',
          injuries: [],
          leaderNames: [],
          isB2B: false,
          oddsDec: dec1,
        },
        away: {
          id: id2,
          name: name2,
          fullName: name2,
          abbr: p2.athlete?.flag?.alt || '',
          logo: p2.athlete?.flag?.href || '',
          score: setsScore(p2),
          linescores: setsArr(p2),
          statsMap: extractStatsMap(p2),
          topLeaders: [],
          rank: rank2,
          seed: p2.seed || null,
          record: rank2 ? `Ranking #${rank2}` : 'Sin ranking Top 200',
          splitRecord: p2.seed ? `Sembrado #${p2.seed}` : '',
          form: '',
          injuries: [],
          leaderNames: [],
          isB2B: false,
          oddsDec: dec2,
        },
        odds: {
          provider: oddsObj.provider?.name || '',
          homeDec: dec1,
          awayDec: dec2,
          drawDec: null,
          spread: null,
          overUnder: null,
          details: groupName || surfaceLabel,
          lineMovement: extractSharpLineMovement(oddsObj),
          liveCurrent: extractLiveCurrentOdds(oddsObj),
        },
        weather: null,
      };

      results.push(analyzeMatch(match));
    }
  }
  return results;
}

// Parse UFC / MMA Fight Cards (every individual bout on the event card!)
function parseUfcEvents(data, league, dates) {
  const results = [];
  const validDates = new Map(dates.map((d) => [d.ymd, d.key]));

  for (const ev of data.events || []) {
    const cardName = ev.shortName || ev.name || 'UFC Fight Night';
    const venueObj = ev.competitions?.[0]?.venue || ev.venue || {};

    for (const comp of ev.competitions || []) {
      const statusObj = comp.status || ev.status || {};
      const state = statusObj.type?.state || 'pre';
      const compDate = comp.date || comp.startDate || ev.date;

      let dayKey = 'today';
      if (compDate && state !== 'in') {
        const dParts = new Intl.DateTimeFormat('en-CA', {
          timeZone: APP_CONFIG.timezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).formatToParts(new Date(compDate));
        const ymd = `${dParts.find((p) => p.type === 'year').value}${dParts.find((p) => p.type === 'month').value}${dParts.find((p) => p.type === 'day').value}`;
        if (!validDates.has(ymd)) continue;
        dayKey = validDates.get(ymd);
      }

      const competitors = comp.competitors || [];
      if (competitors.length < 2) continue;
      const f1 = competitors[0];
      const f2 = competitors[1];
      const name1 = f1.athlete?.displayName || f1.athlete?.shortName || 'Peleador 1';
      const name2 = f2.athlete?.displayName || f2.athlete?.shortName || 'Peleador 2';
      if (/tbd/i.test(name1) || /tbd/i.test(name2)) continue;

      const oddsObj = comp.odds?.[0] || {};
      const dec1 = oddsObj.homeTeamOdds?.moneyLine ? americanToDecimal(oddsObj.homeTeamOdds.moneyLine) : null;
      const dec2 = oddsObj.awayTeamOdds?.moneyLine ? americanToDecimal(oddsObj.awayTeamOdds.moneyLine) : null;
      const rec1 = f1.records?.[0]?.summary || '';
      const rec2 = f2.records?.[0]?.summary || '';
      const weightClass = comp.type?.abbreviation || comp.type?.text || 'MMA';

      const match = {
        uid: `ufc_${ev.id}_${comp.id}`,
        espnEventId: String(ev.id),
        compId: String(comp.id),
        leagueId: league.id,
        leagueLabel: `${cardName} · ${weightClass}`,
        leaguePath: league.path,
        sport: 'ufc',
        emoji: '🥊',
        dayKey,
        dateISO: compDate,
        timeLocal: formatLocalTime(compDate),
        state,
        statusDetail: statusObj.type?.shortDetail || statusObj.type?.description || weightClass,
        liveClock: statusObj.displayClock || '',
        livePeriod: statusObj.period || 0,
        situation: null,
        liveDetails: [],
        broadcast: '',
        venue: {
          name: venueObj.fullName || cardName,
          city: venueObj.address?.city || '',
          country: venueObj.address?.country || '',
          indoor: true,
          neutral: true,
        },
        home: {
          id: String(f1.athlete?.id || f1.id || ''),
          name: name1,
          fullName: name1,
          abbr: f1.athlete?.flag?.alt || '',
          logo: f1.athlete?.flag?.href || f1.athlete?.headshot?.href || '',
          score: f1.winner ? 'W' : '',
          linescores: [],
          statsMap: extractStatsMap(f1),
          topLeaders: [],
          rank: null,
          record: rec1,
          splitRecord: weightClass,
          form: '',
          injuries: [],
          leaderNames: [],
          isB2B: false,
          oddsDec: dec1,
        },
        away: {
          id: String(f2.athlete?.id || f2.id || ''),
          name: name2,
          fullName: name2,
          abbr: f2.athlete?.flag?.alt || '',
          logo: f2.athlete?.flag?.href || f2.athlete?.headshot?.href || '',
          score: f2.winner ? 'W' : '',
          linescores: [],
          statsMap: extractStatsMap(f2),
          topLeaders: [],
          rank: null,
          record: rec2,
          splitRecord: weightClass,
          form: '',
          injuries: [],
          leaderNames: [],
          isB2B: false,
          oddsDec: dec2,
        },
        odds: {
          provider: oddsObj.provider?.name || '',
          homeDec: dec1,
          awayDec: dec2,
          drawDec: null,
          spread: null,
          overUnder: null,
          details: weightClass,
          lineMovement: extractSharpLineMovement(oddsObj),
          liveCurrent: extractLiveCurrentOdds(oddsObj),
        },
        weather: null,
      };
      results.push(analyzeMatch(match));
    }
  }
  return results;
}

// =========================================================================
// V6 DIRECTIONAL SMART TOTALS & PROPS ENGINE (Fixes Blind Over Bias!)
// =========================================================================
function computeSmartTotalsAndProps(match, probPct, poisson, tennisMarkov, injHome, injAway, physics) {
  const { sport, odds, home, away, leagueId, venue } = match;
  let smartTotal = null;
  let smartProps = { corners: null, cards: null };

  if (sport === 'soccer' && poisson) {
    // Poisson-driven smart goal line (NEVER forces ↑2.5 when Poisson says ↑1.5 is 85%+!)
    const u35Pct = +(100 - poisson.over35Pct).toFixed(1);
    if (poisson.over25Pct >= 66) {
      smartTotal = { key: 'goals', dir: 'over', line: 2.5, probPct: poisson.over25Pct, label: '↑ 2.5 Goles' };
    } else if (poisson.over15Pct >= 75) {
      smartTotal = { key: 'goals', dir: 'over', line: 1.5, probPct: poisson.over15Pct, label: '↑ 1.5 Goles' };
    } else if (u35Pct >= 80 && poisson.expectedTotal <= 2.35) {
      smartTotal = { key: 'goals', dir: 'under', line: 3.5, probPct: u35Pct, label: '↓ 3.5 Goles' };
    } else {
      smartTotal = { key: 'goals', dir: 'over', line: 1.5, probPct: poisson.over15Pct, label: '↑ 1.5 Goles' };
    }

    // Selective corners & cards gating differentiated per team profile (no flat 73.9% copies!)
    const tMod = computeSoccerMatchTempoModifiers(match, poisson, probPct, null);
    const estCornQuick = 9.2 + (poisson.expectedTotal - 2.4) * 1.1 + tMod.cornerAdj;
    const cornerProb = Math.max(54, Math.min(91, Math.round(62 + (estCornQuick - 7.5) * 8.2)));
    if (cornerProb >= 78) {
      smartProps.corners = { dir: 'over', line: 7.5, probPct: cornerProb, label: '↑ 7.5 Córners' };
    }

    const cardMult = LEAGUE_CARD_PROFILE[leagueId] ?? 0.98;
    const estCardQuick = Math.max(2.3, 4.05 * cardMult + tMod.cardAdj);
    const cardProb = Math.max(52, Math.min(89, Math.round(56 + (estCardQuick - 2.5) * 13.5)));
    if (cardProb >= 75) {
      smartProps.cards = { dir: 'over', line: 2.5, probPct: cardProb, label: '↑ 2.5 Tarjetas' };
    }
  } else if (sport === 'tennis' && tennisMarkov) {
    if (tennisMarkov.under215Pct >= 66) {
      smartTotal = { key: 'games', dir: 'under', line: 21.5, probPct: tennisMarkov.under215Pct, label: '↓ 21.5 Juegos' };
    } else if (tennisMarkov.over195Pct >= 66) {
      smartTotal = { key: 'games', dir: 'over', line: 19.5, probPct: tennisMarkov.over195Pct, label: '↑ 19.5 Juegos' };
    } else {
      const dir = probPct >= 82 ? 'under' : 'over';
      const line = dir === 'under' ? 21.5 : 20.5;
      const p = dir === 'under' ? tennisMarkov.under215Pct : tennisMarkov.over205Pct;
      smartTotal = { key: 'games', dir, line, probPct: p, label: `${dir === 'under' ? '↓' : '↑'} ${line} Juegos` };
    }
  } else if (typeof odds.overUnder === 'number' && odds.overUnder > 0) {
    // Directional Over/Under for NBA, NCAAB, NFL, NHL, MLB using fatigue, star injuries, weather & line movement!
    const line = odds.overUnder;
    let deltaPts = 0;

    // 1. Line movement signal (sharp total steam!)
    if (typeof odds.lineMovement?.totalShift === 'number') {
      deltaPts += odds.lineMovement.totalShift * 0.75;
    }

    // 2. Fatigue slowdown (calibrated realistic B2B effect — never blindly subtract -8 pts off Vegas O/U!)
    const b2bCount = (home.isB2B ? 1 : 0) + (away.isB2B ? 1 : 0);
    if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw') {
      deltaPts -= b2bCount * 1.3;
      // Missing star scorers drop total
      const starsMissing = (injHome?.starOut?.length || 0) + (injAway?.starOut?.length || 0);
      deltaPts -= starsMissing * 3.2;
      // Extreme high-line regression only at very high totals
      if (sport === 'nba' && line >= 235.5) deltaPts -= 1.2;
      if (sport === 'nba' && line <= 212.5 && b2bCount === 0 && starsMissing === 0) deltaPts += 1.6;
      if (physics && physics.elevM >= 1500) deltaPts += 1.4; // Denver altitude slightly faster transition
    } else if (sport === 'nhl') {
      deltaPts -= b2bCount * 0.25;
      // Audited fact: NHL 6.5 lines finish UNDER most of the time!
      if (line >= 6.5) deltaPts -= 0.55;
      else if (line <= 5.5) deltaPts += 0.25;
    } else if (sport === 'nfl' || sport === 'ncaaf') {
      // Cold outdoor winter weather (December games!) and wind strongly depress passing & scoring totals!
      const isOutdoor = !venue.indoor && (!physics || !physics.isIndoor);
      if (isOutdoor && physics && (physics.windKmh >= 18 || (match.weather?.rainProb || 0) >= 55)) {
        deltaPts -= 3.8;
      }
      if (isOutdoor && match.weather?.available && typeof match.weather.tempC === 'number' && match.weather.tempC <= 7) {
        deltaPts -= 2.6;
      }
      if (sport === 'nfl' && line >= 47.5) deltaPts -= 2.0;
      if (sport === 'ncaaf' && line >= 60.5) deltaPts -= 2.4;
    }

    // Blend real ESPN per-team PPG when available (25% weight toward true season scoring rate)
    const hPpg = home.realStats?.ptsPG ?? home.standing?.avgPF ?? null;
    const aPpg = away.realStats?.ptsPG ?? away.standing?.avgPF ?? null;
    if (hPpg && aPpg && sport !== 'nhl') {
      const teamSum = hPpg + aPpg;
      if (teamSum > line * 0.65 && teamSum < line * 1.45) {
        deltaPts += (teamSum - line) * 0.25;
      }
    }

    const projected = +(line + deltaPts).toFixed(1);
    const pOver = pointsOverProb(projected, line, sport);
    const pUnder = +(100 - pOver).toFixed(1);
    const dir = pOver >= pUnder ? 'over' : 'under';
    const bestP = Math.max(pOver, pUnder);

    // V14 Precision Fix: Require genuine statistical edge (>= 60.5%) before sealing a tight Vegas total (stops 50/50 coinflips!)
    smartTotal = {
      key: 'points',
      dir,
      line,
      projected,
      probPct: bestP,
      confident: bestP >= 60.5,
      label: `${dir === 'over' ? '↑' : '↓'} ${line} ${sport === 'nhl' ? 'Goles' : 'Pts'}`,
    };
  }

  return { smartTotal, smartProps };
}

function buildOptimalPlayPortfolio(match, probPct, estOdds, fav, poisson, tennisMarkov, entropy, smartTotal) {
  const { sport, home, away } = match;
  const candidates = [];

  const mkCandidate = (marketType, label, pPct, oddsVal, reason) => {
    const cleanP = +Math.max(45, Math.min(95.5, pPct)).toFixed(1);
    const cleanOdds = +(oddsVal || Math.max(1.04, (100 / cleanP) * 0.95)).toFixed(2);
    const ev = computeEVandKelly(cleanP, cleanOdds, APP_CONFIG.defaultBankroll);
    const optScore = +(cleanP * 0.72 + (100 - Math.min(100, entropy.bits * 62)) * 0.14 + Math.max(-8, Math.min(12, ev.evPct)) * 1.1).toFixed(1);
    return {
      marketType,
      label,
      probPct: cleanP,
      estOdds: cleanOdds,
      fairOdds: ev.fairOdds,
      evPct: ev.evPct,
      optScore,
      reason,
    };
  };

  const winLabel =
    sport === 'soccer'
      ? `Gana ${fav.name} (PA 90')`
      : sport === 'tennis'
      ? `Gana ${fav.name}`
      : `Gana ${fav.name} (ML / PA)`;
  candidates.push(mkCandidate('winner', winLabel, probPct, estOdds, 'Resultado principal bayesiano'));

  if (sport === 'soccer' && poisson) {
    const isHomeFav = match.home.name === fav.name;
    const dcProb = isHomeFav ? poisson.doubleChance1XPct : poisson.doubleChanceX2Pct;
    const dcLabel = isHomeFav ? `Doble Oportunidad ${home.name} o Empate (1X)` : `Doble Oportunidad ${away.name} o Empate (X2)`;
    candidates.push(mkCandidate('double_chance', dcLabel, dcProb, null, `Protege empate (${poisson.drawPct}% Poisson)`));

    if (poisson.over15Pct >= 70) {
      candidates.push(
        mkCandidate('over_goals', 'Más de 1.5 Goles (↑ 1.5)', poisson.over15Pct, null, `Poisson proyecta ${poisson.expectedTotal} goles`)
      );
    }
    const under35Pct = +(100 - poisson.over35Pct).toFixed(1);
    if (under35Pct >= 74 && poisson.expectedTotal <= 2.6) {
      candidates.push(
        mkCandidate('under_goals', 'Menos de 3.5 Goles (↓ 3.5)', under35Pct, null, `Ritmo cerrado (~${poisson.expectedTotal} goles)`)
      );
    }
  }

  if (sport === 'tennis' && tennisMarkov) {
    if (tennisMarkov.under215Pct >= 68) {
      candidates.push(
        mkCandidate('under_games', 'Juegos Totales ↓ 21.5', tennisMarkov.under215Pct, null, `Markov proyecta ${tennisMarkov.expectedGames} juegos`)
      );
    }
    if (tennisMarkov.over195Pct >= 70 && probPct < 78) {
      candidates.push(
        mkCandidate('over_games', 'Juegos Totales ↑ 19.5', tennisMarkov.over195Pct, null, `Partido peleado (~${tennisMarkov.expectedGames} juegos)`)
      );
    }
  }

  if (smartTotal && smartTotal.key === 'points' && smartTotal.confident) {
    candidates.push(
      mkCandidate(
        smartTotal.dir === 'over' ? 'over_points' : 'under_points',
        `Total ${smartTotal.label}`,
        smartTotal.probPct,
        1.87,
        `Proyección ajustada ~${smartTotal.projected} vs línea ${smartTotal.line}`
      )
    );
  }

  let optimalPlay = candidates[0];
  if (probPct < 72 || sport === 'nhl') {
    const sorted = [...candidates].sort((a, b) => b.probPct - a.probPct);
    if (sorted[0] && sorted[0].probPct >= probPct + 7) {
      optimalPlay = sorted[0];
    }
  }

  return { optimalPlay, candidatePlays: candidates };
}

// =========================================================================
// V6 MASTER ANALYTICAL ENGINE
// =========================================================================
export function analyzeMatch(match) {
  const { home, away, odds, sport, venue } = match;
  const reasons = [];
  const risks = [];
  let favSide = 'home';
  let marketProb = null;
  let marketDrawProb = 0;
  let vigPct = null;
  let devigMethod = 'Modelo';

  // 1. Power/Shin Vig-Free Market Probability
  const vf = vigFreeProbs(odds.homeDec, odds.awayDec, odds.drawDec);
  if (vf) {
    vigPct = vf.vigPct;
    devigMethod = vf.method || 'Power/Shin';
    marketDrawProb = vf.probDraw || 0;
    if (vf.probA >= vf.probB) {
      favSide = 'home';
      marketProb = vf.probA;
    } else {
      favSide = 'away';
      marketProb = vf.probB;
    }
  } else if (typeof odds.spread === 'number' && Math.abs(odds.spread) > 0) {
    const approxProb = spreadToWinProb(Math.abs(odds.spread), sport);
    const det = (odds.details || '').toUpperCase();
    // Canonical ESPN spread sign: negative spread (<0) means HOME is favored; positive (>0) means AWAY is favored!
    if (odds.spread > 0) favSide = 'away';
    else if (odds.spread < 0) favSide = 'home';
    else favSide = away.abbr && det.startsWith(away.abbr.toUpperCase()) ? 'away' : 'home';
    marketProb = Math.min(95, Math.max(50, approxProb));
    devigMethod = 'Normal CDF (Spread)';
  }

  // 2. Weighted Star Injury Impact (V6)
  const injHome = scoreTeamInjuryImpact(home.injuries, home.leaderNames, sport);
  const injAway = scoreTeamInjuryImpact(away.injuries, away.leaderNames, sport);

  // 3. Independent Log-Odds Power Model
  let homeLogit = 0;
  let hasRecordData = false;
  let hasSplitOrForm = false;

  if (!venue.neutral && sport !== 'tennis' && sport !== 'ufc') {
    homeLogit +=
      sport === 'ncaab'
        ? 0.30
        : sport === 'ncaaw'
        ? 0.24
        : sport === 'soccer'
        ? 0.28
        : sport === 'nba'
        ? 0.16
        : sport === 'nfl' || sport === 'ncaaf'
        ? 0.16
        : 0.11;
  }

  const hRec = parseRecord(home.record);
  const aRec = parseRecord(away.record);
  if (hRec && aRec && hRec.total >= 3 && aRec.total >= 3) {
    hasRecordData = true;
    homeLogit += (hRec.winPct - aRec.winPct) * 2.55;
  }

  const hSplit = parseRecord(home.splitRecord);
  const aSplit = parseRecord(away.splitRecord);
  if (hSplit && aSplit && hSplit.total >= 2 && aSplit.total >= 2) {
    hasSplitOrForm = true;
    homeLogit += (hSplit.winPct - aSplit.winPct) * 1.15;
  }

  const hForm = parseFormString(home.form);
  const aForm = parseFormString(away.form);
  if (hForm && aForm) {
    hasSplitOrForm = true;
    homeLogit += (hForm.pct - aForm.pct) * 1.25;
  }

  // V9 Real Standings Pythagorean Power & Table Strength (auto-hydrated across all major leagues!)
  const hStand = home.standing;
  const aStand = away.standing;
  if (hStand?.pythWinPct && aStand?.pythWinPct && hStand.gp >= 4 && aStand.gp >= 4) {
    hasRecordData = true;
    homeLogit += ((hStand.pythWinPct - aStand.pythWinPct) / 100) * 1.65;
  }

  // V9 MLB Probable Starting Pitchers ERA Edge
  if (sport === 'mlb' && home.pitcher?.era && away.pitcher?.era) {
    const eraEdge = away.pitcher.era - home.pitcher.era; // positive favors home
    homeLogit += Math.max(-0.45, Math.min(0.45, eraEdge * 0.14));
  }

  if (sport === 'tennis') {
    const r1 = home.rank || 450;
    const r2 = away.rank || 450;
    if (home.rank || away.rank) hasRecordData = true;
    const logGap = Math.log2(r2 + 4) - Math.log2(r1 + 4);
    homeLogit = Math.max(-2.4, Math.min(2.4, logGap * 0.62));
  } else if (sport === 'ncaab' || sport === 'ncaaw' || sport === 'ncaaf') {
    const r1 = home.rank || 90;
    const r2 = away.rank || 90;
    if (home.rank && !away.rank) homeLogit += (28 - home.rank) * 0.042;
    if (away.rank && !home.rank) homeLogit -= (28 - away.rank) * 0.042;
    if (home.rank && away.rank) homeLogit += (r2 - r1) * 0.036;
  }

  if (home.isB2B && !away.isB2B) homeLogit -= 0.16;
  else if (away.isB2B && !home.isB2B) homeLogit += 0.16;

  // Star-weighted injury differential in log-odds!
  const injDiff = injAway.impactScore - injHome.impactScore;
  if (Math.abs(injDiff) >= 0.8) {
    homeLogit += Math.max(-0.72, Math.min(0.72, injDiff * 0.11));
  }

  const kpEarly = computeAdjustedEfficiencyMatchup(match, null, 'home');
  const rawModelHomePct = +(logitToProb(homeLogit) * 100).toFixed(1);
  // Smooth blend with Opponent-Adjusted Efficiency (eliminates erratic 90% -> 50% jumps!)
  const kpWeight = kpEarly.home.gp >= 4 && kpEarly.away.gp >= 4 ? 0.34 : 0.16;
  const modelHomePct = +((rawModelHomePct * (1 - kpWeight) + kpEarly.effHomePct * kpWeight)).toFixed(1);
  const modelAwayPct = +(100 - modelHomePct).toFixed(1);

  let modelProb;
  if (marketProb === null) {
    if (modelHomePct >= modelAwayPct) {
      favSide = 'home';
      modelProb = modelHomePct;
    } else {
      favSide = 'away';
      modelProb = modelAwayPct;
    }
  } else {
    modelProb = favSide === 'home' ? modelHomePct : modelAwayPct;
  }

  let fav = favSide === 'home' ? home : away;
  let dog = favSide === 'home' ? away : home;
  let favInj = favSide === 'home' ? injHome : injAway;
  let dogInj = favSide === 'home' ? injAway : injHome;

  // 4. V6 Sharp Steam / Reverse Line Movement Detection (Open vs Current!)
  const lm = odds.lineMovement || {};
  const favSteamPct = favSide === 'home' ? lm.homeShiftPct : lm.awayShiftPct;
  let steamSignal = null;
  let logitAdj = 0;

  if (typeof favSteamPct === 'number') {
    if (favSteamPct >= 3.0) {
      steamSignal = {
        type: 'for',
        deltaPct: favSteamPct,
        label: `📈 Movimiento de línea (+${favSteamPct}% a favor)`,
      };
      logitAdj += Math.min(0.12, favSteamPct * 0.022);
      reasons.unshift(`⚡ Movimiento Sharp (Open→Actual): dinero profesional empujó a ${fav.name} +${favSteamPct}%`);
    } else if (favSteamPct <= -3.0) {
      steamSignal = {
        type: 'against',
        deltaPct: favSteamPct,
        label: `🚨 RLM Contra (${favSteamPct}%)`,
      };
      logitAdj += Math.max(-0.18, favSteamPct * 0.03);
      risks.unshift(`🚨 ALERTA DINERO PRO (RLM): La línea cayó ${favSteamPct}% contra ${fav.name} — posible baja filtrada o rotación`);
    }
  }

  // 5. Biomechanics & Physics (with instant elevation lookup so EVERY match gets real ρ & altitude!)
  const instantElev = match.weather?.elevation ?? lookupCityElevation(venue.city);
  const physics = computeAtmosphericPhysics(
    match.weather || { isIndoor: venue.indoor || INDOOR_SPORTS.has(sport), elevation: instantElev },
    sport
  );
  const bioHome = computeBiomechanicalProfile(home, null, match.weather || { elevation: instantElev }, false, sport);
  const bioAway = computeBiomechanicalProfile(away, null, match.weather || { elevation: instantElev }, true, sport);

  // Only penalize relative B2B fatigue (if BOTH teams are B2B, fatigue cancels out!)
  if (fav.isB2B && !dog.isB2B) {
    logitAdj -= 0.11;
    risks.push(`🔋 Fatiga B2B: ${fav.name} jugó AYER vs ${dog.name} descansado`);
  } else if (fav.isB2B && dog.isB2B) {
    risks.push(`🔋 Ambos equipos vienen de jugar ayer (B2B mutuo)`);
  }

  if (favInj.starOut.length) {
    logitAdj -= Math.min(0.45, favInj.starOut.length * 0.24);
    risks.unshift(`⭐🏥 BAJA ESTRELLA EN FAVORITO: ${favInj.starOut.join(', ')} (${fav.name}) OUT`);
  } else if (favInj.impactScore >= 3.2) {
    logitAdj -= Math.min(0.35, (favInj.impactScore - 2.0) * 0.08);
    risks.push(`🏥 Alerta bajas en favorito: ${fav.name} acumula carga de bajas (${favInj.outCount} OUT)`);
  }

  if (dogInj.starOut.length) {
    logitAdj += Math.min(0.30, dogInj.starOut.length * 0.16);
    reasons.unshift(`⭐🏥 Rival sin estrella: ${dogInj.starOut.join(', ')} (${dog.name}) OUT`);
  } else if (dogInj.impactScore >= 3.2) {
    logitAdj += Math.min(0.22, (dogInj.impactScore - 2.0) * 0.06);
    reasons.push(`🏥 Rival mermado: ${dog.name} llega con ${dogInj.outCount} bajas oficiales`);
  }

  if (sport === 'soccer' && (match.leagueId.includes('cup') || match.leagueId.includes('copa'))) {
    if (favSide === 'away' && (marketProb || modelProb) < 88) {
      logitAdj -= 0.16;
      risks.push('🔄 Partido de Copa de visitante: riesgo de rotación de titulares');
    }
    if (match.leagueId === 'eng.league_cup') {
      risks.push('⏱️ Regla Carabao Cup: empate en 90\' va directo a penales');
    }
  }

  if (fav.form) {
    const f = parseFormString(fav.form);
    if (f && f.pct >= 0.65) reasons.push(`🔥 Racha reciente sólida de ${fav.name}: ${f.raw}`);
    else if (f && f.pct <= 0.35) {
      logitAdj -= 0.32;
      risks.push(`📉 ¡ALERTA RACHA! ${fav.name} viene en declive reciente (${f.raw})`);
    }
  }

  let probPct;
  if (marketProb !== null) {
    const fused = bayesianLogitFuse(
      [
        { prob: marketProb / 100, weight: 0.82 },
        { prob: modelProb / 100, weight: 0.18 },
      ],
      logitAdj
    );
    probPct = +(fused * 100).toFixed(1);
    if (marketProb >= 82 && logitAdj >= -0.05) {
      probPct = Math.max(probPct, +(marketProb - 2.6).toFixed(1));
    }
  } else {
    probPct = +(bayesianLogitFuse([{ prob: modelProb / 100, weight: 1.0 }], logitAdj) * 100).toFixed(1);
  }

  // CRITICAL FIX v28: If adjustments push favorite below 50%, FLIP to the actual favored opponent instead of clamping at 50%!
  if (probPct < 50 && sport !== 'soccer') {
    favSide = favSide === 'home' ? 'away' : 'home';
    fav = favSide === 'home' ? home : away;
    dog = favSide === 'home' ? away : home;
    favInj = favSide === 'home' ? injHome : injAway;
    dogInj = favSide === 'home' ? injAway : injHome;
    probPct = +(100 - probPct).toFixed(1);
    if (marketProb !== null) marketProb = +(100 - marketProb).toFixed(1);
    modelProb = favSide === 'home' ? modelHomePct : modelAwayPct;
  }

  if (sport === 'nhl') {
    probPct = Math.min(probPct, 69.5);
    risks.push('🏒 Alta varianza NHL: porteros alteran la distribución esperada');
  } else if (sport === 'ncaaw' && marketProb === null) {
    // High-variance college women's without real Vegas ML: prevent overconfident 86–92% picks!
    probPct = Math.min(probPct, 81.5);
  }

  probPct = +Math.max(50, Math.min(94.8, probPct)).toFixed(1);

  // 6. Consensus / Divergence & Confidence
  const gapMarketModel = marketProb !== null ? +(Math.abs(marketProb - modelProb)).toFixed(1) : 0;
  let consensusStatus = 'Modelo Estadístico';
  let consensusTone = 'neutral';
  if (marketProb !== null) {
    if (gapMarketModel <= 6.5) {
      consensusStatus = '✅ Consenso Total';
      consensusTone = 'strong';
      reasons.push(`🧠 Consenso matemático: Mercado (${marketProb}%) y Modelo (${modelProb}%) coinciden`);
    } else if (gapMarketModel <= 13.5) {
      consensusStatus = '⚖️ Consenso Parcial';
      consensusTone = 'mid';
    } else {
      consensusStatus = `🚨 Divergencia ${gapMarketModel}%`;
      consensusTone = 'warn';
      risks.push(`⚠️ Diferencia notable entre cuota (${marketProb}%) y proyección (${modelProb}%) — revisar alineaciones`);
    }
  }

  let confidencePct = 46;
  if (marketProb !== null) confidencePct += 26;
  else confidencePct -= 10;
  if (hasRecordData) confidencePct += 10;
  if (hasSplitOrForm) confidencePct += 8;
  if (consensusTone === 'strong') confidencePct += 7;
  if (consensusTone === 'warn') confidencePct -= 12;
  if (steamSignal?.type === 'for') confidencePct += 5;
  if (steamSignal?.type === 'against') confidencePct -= 10;
  if (favInj.starOut.length) confidencePct -= 12;
  if (sport === 'nhl') confidencePct -= 16;
  if (sport === 'tennis' && venue.indoor) confidencePct += 5;
  confidencePct = Math.max(22, Math.min(98, Math.round(confidencePct)));

  if (marketProb !== null) {
    const favDec = favSide === 'home' ? odds.homeDec : odds.awayDec;
    reasons.push(`📊 De-Vig ${devigMethod} (vig ${vigPct ?? '?'}%): ${fav.name} ${marketProb}% real${favDec ? ` (~${favDec.toFixed(2)}x)` : ''}`);
  }
  if (hRec?.rawPctDisplay !== null && aRec?.rawPctDisplay !== null && hRec && aRec) {
    reasons.push(`🔢 Ratio aritmético: ${home.name} ${hRec.rawPctDisplay}% (${home.record}) vs ${away.name} ${aRec.rawPctDisplay}% (${away.record})`);
  }
  if (dog.isB2B && !fav.isB2B) {
    reasons.push(`⚡ Ventaja biomecánica: ${dog.name} jugó ayer (B2B) vs ${fav.name} fresco`);
  }

  if (hStand?.rank && aStand?.rank) {
    const gap = Math.abs(hStand.rank - aStand.rank);
    if (gap >= 5 || hStand.pythWinPct) {
      reasons.push(
        `📊 Tabla Oficial: ${home.name} #${hStand.rank} (${hStand.avgPF ?? '-'} PF / ${hStand.avgPA ?? '-'} PC · Pitág. ${hStand.pythWinPct ?? '-'}%) vs ${away.name} #${aStand.rank} (${aStand.avgPF ?? '-'} PF / ${aStand.avgPA ?? '-'} PC · Pitág. ${aStand.pythWinPct ?? '-'}%)`
      );
    }
  }
  if (sport === 'mlb' && home.pitcher && away.pitcher) {
    reasons.unshift(`⚾ Abridores MLB: ${home.pitcher.name} (ERA ${home.pitcher.era ?? 'N/D'}) vs ${away.pitcher.name} (ERA ${away.pitcher.era ?? 'N/D'})`);
  }

  // 7. Sub-models: Dixon-Coles Poisson (NOW WITH REAL STANDINGS GF/GA!) / Tennis Markov + Directional Smart Totals
  let poisson = null;
  let tennisMarkov = null;
  let totalsHint = null;

  if (sport === 'soccer') {
    const womenBoost = /wchampions|\.w|reina|femenil|women/i.test(`${match.leagueId} ${match.leagueLabel}`) ? 0.28 : 0;
    const leagueBaseGoals =
      /ned\.|ger\.|aus\.|sco\.|sui\.|usa\.|ksa\.|uefa\.champions/i.test(match.leagueId)
        ? 2.72
        : /arg\.|gre\.|ita\.2|esp\.2|fra\.2/i.test(match.leagueId)
        ? 2.18
        : 2.45;
    // Differentiate zero-odds games subtly using actual team records/form/home edge so fixtures never clone identical 1.25-1.25!
    const recPaceAdj =
      hRec && aRec ? +(((hRec.winPct + aRec.winPct - 1.0) * 0.36) + (Math.abs(hRec.winPct - aRec.winPct) * 0.28)).toFixed(2) : 0;
    const totalExpBase = odds.overUnder || +((leagueBaseGoals + (probPct >= 82 ? 0.28 : probPct >= 72 ? 0.12 : 0) + womenBoost + recPaceAdj)).toFixed(2);
    const favShare = Math.min(0.78, Math.max(0.51, 0.50 + ((probPct - 50) / 100) * 0.68));
    let lHome = favSide === 'home' ? totalExpBase * favShare : totalExpBase * (1 - favShare);
    let lAway = favSide === 'away' ? totalExpBase * favShare : totalExpBase * (1 - favShare);
    if (!venue.neutral && Math.abs(lHome - lAway) < 0.08) {
      lHome += 0.09;
      lAway = Math.max(0.45, lAway - 0.06);
    }

    // Blend with REAL Standings Goals For / Goals Against when available (55% market-anchored + 45% real team GF/GA!)
    if (hStand?.avgPF && hStand?.avgPA && aStand?.avgPF && aStand?.avgPA && hStand.gp >= 4 && aStand.gp >= 4) {
      const realLH = Math.max(0.35, Math.min(3.8, (hStand.avgPF + aStand.avgPA) / 2 * 1.06));
      const realLA = Math.max(0.30, Math.min(3.5, (aStand.avgPF + hStand.avgPA) / 2 * 0.94));
      lHome = lHome * 0.55 + realLH * 0.45;
      lAway = lAway * 0.55 + realLA * 0.45;
    }
    poisson = dixonColesSoccerMatrix(lHome, lAway);
  } else if (sport === 'tennis') {
    tennisMarkov = tennisMarkovModel(probPct, match.surface, venue.indoor);
  }

  // V8 Omnisport Invisible-Factors Super-Intelligence (ALL 10+ sports, Men & Women, Derbies, Jet Lag, NHL Goalies, Bowls, UFC)
  const omnisport = computeOmnisportIntelligence(match, {
    physics,
    probPct,
    favSide,
    vigPct,
    steamSignal,
  });
  if (omnisport.logitDelta !== 0) {
    const adjP = bayesianLogitFuse([{ prob: probPct / 100, weight: 1.0 }], omnisport.logitDelta) * 100;
    probPct = +Math.max(50, Math.min(sport === 'nhl' ? 69.5 : 94.8, adjP)).toFixed(1);
  }
  for (const fac of omnisport.factors) {
    if (fac.impact === 'risk' && risks.length < 5 && !risks.some((r) => r.includes(fac.title.slice(0, 18)))) {
      risks.push(`${fac.icon} ${fac.title}`);
    } else if (fac.impact === 'pro' && reasons.length < 6 && !reasons.some((r) => r.includes(fac.title.slice(0, 18)))) {
      reasons.push(`${fac.icon} ${fac.title}`);
    }
  }

  const { smartTotal, smartProps } = computeSmartTotalsAndProps(
    match,
    probPct,
    poisson,
    tennisMarkov,
    injHome,
    injAway,
    physics
  );

  if (sport === 'soccer' && poisson) {
    totalsHint = {
      label: `Poisson ${poisson.expectedTotal} goles · Top: ${poisson.topScores[0].score} (${poisson.topScores[0].pct}%)`,
      safePick: `${smartTotal.label} (${smartTotal.probPct}% Poisson)`,
      range: `${poisson.topScores.slice(0, 2).map((s) => s.score).join(' o ')} · ${smartTotal.label} (${smartTotal.probPct}%)`,
    };
  } else if (sport === 'tennis' && tennisMarkov) {
    totalsHint = {
      label: `Markov: ${tennisMarkov.expectedGames} juegos est. · 2-0: ${tennisMarkov.fav20Pct}%`,
      safePick: `${smartTotal.label} (${smartTotal.probPct}% Markov)`,
      range: `~${tennisMarkov.expectedGames} juegos · 3er set: ${tennisMarkov.threeSetsPct}%`,
    };
  } else if (smartTotal) {
    totalsHint = {
      label: `Total mercado: ${smartTotal.line} · Proy. IA: ~${smartTotal.projected}`,
      safePick: `${smartTotal.label} (${smartTotal.probPct}% Normal CDF)`,
      range: `Proyección ~${smartTotal.projected} · ${smartTotal.label} (${smartTotal.probPct}%)`,
    };
  }

  // 8. Shannon Entropy & Optimal Play Portfolio
  const entropy =
    sport === 'soccer' && poisson
      ? shannonEntropy([poisson.homeWinPct / 100, poisson.drawPct / 100, poisson.awayWinPct / 100])
      : shannonEntropy([probPct / 100, (100 - probPct) / 100]);

  const tier = getTier(probPct);
  const estOdds =
    (favSide === 'home' ? odds.homeDec : odds.awayDec) ||
    +(Math.max(1.03, (100 / probPct) * 0.96)).toFixed(2);
  const entPenalty = 1 - (entropy?.bits ?? 0.5) * 0.35;
  const ev = computeEVandKelly(probPct, estOdds, APP_CONFIG.defaultBankroll, 0.25, entPenalty);

  const { optimalPlay, candidatePlays } = buildOptimalPlayPortfolio(
    match,
    probPct,
    estOdds,
    fav,
    poisson,
    tennisMarkov,
    entropy,
    smartTotal
  );

  const bestAltMarket =
    optimalPlay.marketType !== 'winner'
      ? { label: optimalPlay.label, probPct: optimalPlay.probPct, estOdds: optimalPlay.estOdds, reason: optimalPlay.reason }
      : null;

  let recAction;
  if (probPct >= 85) {
    recAction = sport === 'soccer' ? `Gana ${fav.name} (PA 90')` : sport === 'tennis' ? `Gana ${fav.name}` : `Gana ${fav.name} (ML / PA)`;
  } else if (probPct >= 75) {
    recAction = sport === 'soccer' ? `Gana ${fav.name} (PA)` : `Gana ${fav.name}`;
  } else if (probPct >= 70) {
    recAction = `Lean Sólido: ${fav.name}`;
  } else if (bestAltMarket) {
    recAction = bestAltMarket.label;
  } else {
    recAction = `Ventaja Estadística: ${fav.name}`;
  }

  const baseScenario =
    sport === 'soccer' && poisson
      ? `${fav.name} controla el partido (marcador probable ${poisson.topScores[0].score} o ${poisson.topScores[1].score}, ${smartTotal.label} al ${smartTotal.probPct}%).`
      : sport === 'tennis' && tennisMarkov
      ? `${fav.name} impone saque (${tennisMarkov.fav20Pct}% en 2 sets, ~${tennisMarkov.expectedGames} juegos).`
      : `${fav.name} proyecta ventaja estadística (${probPct}% · previsibilidad ${entropy.predictabilityPct}%).`;

  const mainRiskScenario =
    risks[0] ||
    (sport === 'soccer'
      ? `Empate cerrado (${poisson ? `empate ${poisson.drawPct}%` : 'varianza de 90 min'}).`
      : sport === 'tennis'
      ? `Quiebre temprano o tie-break en ${match.surface || 'pista dura'}.`
      : sport === 'mlb'
      ? `Volatilidad del pitcheo abridor, bullpen o racha de extrabases.`
      : sport === 'rugby'
      ? `Disciplina en penales, juego cerrado en scrum o clima en cancha abierta.`
      : sport === 'nhl'
      ? `Rendimiento de porteros y efectividad en power play.`
      : sport === 'nfl' || sport === 'ncaaf'
      ? `Entregas de balón (turnovers), equipos especiales o clima.`
      : sport === 'ufc'
      ? `Golpe decisivo, derribo temprano o tarjetas cerradas de jueces.`
      : sport === 'volleyball'
      ? `Rachas de saque/bloqueo o partido alargado a 5to set.`
      : sport === 'lacrosse'
      ? `Eficacia del portero y duelos de posesión (face-offs).`
      : `Varianza en tiros de campo o descanso de última hora.`);

  const playerSearchTokens = [
    ...(home.leaderNames || []),
    ...(away.leaderNames || []),
    ...((home.topLeaders || []).map((l) => `${l.fullName || ''} ${l.name || ''}`)),
    ...((away.topLeaders || []).map((l) => `${l.fullName || ''} ${l.name || ''}`)),
    ...((home.injuries || []).map((i) => i.name || '')),
    ...((away.injuries || []).map((i) => i.name || '')),
  ].filter(Boolean).join(' ');

  const searchIndex = normalizeSearchText(
    `${home.fullName} ${home.name} ${home.abbr} ${away.fullName} ${away.name} ${away.abbr} ${match.leagueLabel} ${venue.city} ${venue.name} ${sport} ${recAction} ${optimalPlay.label} ${playerSearchTokens} ${ev.isPositiveEV ? '+ev valor' : ''} ${steamSignal ? 'steam sharp rlm' : ''} ${favInj.starOut.length || dogInj.starOut.length ? 'estrella baja lesion' : ''} ${fav.isB2B || dog.isB2B ? 'b2b cansancio' : ''} ${venue.indoor ? 'indoor techado' : 'outdoor'}`
  );

  // V29 Opponent-Adjusted Efficiency + Calibrated 90% Probability Interval [probLow% – probHigh%]
  const kenpom = computeAdjustedEfficiencyMatchup(match, probPct, favSide);

  match.analysis = {
    favSide,
    favName: fav.name,
    dogName: dog.name,
    probPct,
    probLow: kenpom.uncertainty.probLow,
    probHigh: kenpom.uncertainty.probHigh,
    uncertaintyGrade: kenpom.uncertainty.grade,
    kenpom,
    marketProb,
    marketDrawProb,
    modelProb,
    vigPct,
    devigMethod,
    steamSignal,
    starInjuryAlert: favInj.starOut.length ? favInj.starOut : null,
    dogStarOut: dogInj.starOut.length ? dogInj.starOut : null,
    fairOdds: ev.fairOdds,
    estOdds,
    ev,
    confidencePct,
    consensusStatus,
    consensusTone,
    gapMarketModel,
    entropy,
    physics,
    omnisport,
    biomechanics: { home: bioHome, away: bioAway },
    poisson,
    tennisMarkov,
    smartTotal,
    smartProps,
    optimalPlay,
    candidatePlays,
    bestAltMarket,
    baseScenario,
    mainRiskScenario,
    tier,
    recAction,
    totalsHint,
    reasons,
    risks,
    searchIndex,
    homeWinRatioPct: hRec?.rawPctDisplay ?? null,
    awayWinRatioPct: aRec?.rawPctDisplay ?? null,
  };

  match.analysis.monteCarlo = runMonteCarloMatch(match, {}, 2000);
  // V10 Fast PA Edge Estimate for Draftea Pago Anticipado (1,200 fast trials on card; full 10,000 trials in modal!)
  if (sport === 'soccer' && poisson) {
    const quickSim = runDeepMatchSimulation10k(match, { lambdaHome: poisson.lambdaHome, lambdaAway: poisson.lambdaAway }, 1200);
    match.analysis.paProbPct = quickSim.favPaPct;
    match.analysis.paBonusEdgePct = quickSim.paBonusEdgePct;
  }
  match.analysis.liveIntel = match.state === 'in' ? computeLiveMatchIntelligence(match) : null;
  match.analysis.cardMetrics = buildCardMetrics(match);
  match.analysis.statMarkets = buildTeamStatMarkets(match);
  const baseTactics = buildTacticalDecisions(match, physics, bioHome, bioAway, null, null);
  match.analysis.tacticalDecisions = match.analysis.liveIntel?.liveVerdict
    ? [match.analysis.liveIntel.liveVerdict, ...baseTactics]
    : baseTactics;

  return match;
}

// =========================================================================
// V12 QUANT MASTER: UNIVERSAL TEAM STAT MARKETS ENGINE
// Uses REAL Per-Team ESPN Stats (Empirical Bayes Shrinkage) +
// Exact Negative Binomial (discrete skewed counts) + Student-t (heavy-tailed totals)!
// =========================================================================
function studentTOverPct(mean, line, sd) {
  const t = ((mean - line) / Math.max(0.5, sd)) * 1.1832;
  return +Math.max(4, Math.min(96, studentTCDF(t, 7) * 100)).toFixed(1);
}

// Empirical Bayes shrinkage blending real ESPN per-team averages with structural league prior
function blendRealTeamSum(hVal, aVal, leaguePrior, maxReasonable, minReasonable) {
  const hasH = Number.isFinite(hVal) && hVal > 0;
  const hasA = Number.isFinite(aVal) && aVal > 0;
  if (hasH && hasA) {
    const rawSum = hVal + aVal;
    if (rawSum >= minReasonable && rawSum <= maxReasonable) {
      return { val: +(rawSum * 0.72 + leaguePrior * 0.28).toFixed(1), isReal: true, breakdown: `${hVal.toFixed(1)}+${aVal.toFixed(1)}` };
    }
  } else if (hasH || hasA) {
    const known = hasH ? hVal : aVal;
    const rawSum = known + leaguePrior * 0.5;
    if (rawSum >= minReasonable && rawSum <= maxReasonable) {
      return { val: +(rawSum * 0.45 + leaguePrior * 0.55).toFixed(1), isReal: true, breakdown: `${known.toFixed(1)}+prior` };
    }
  }
  return { val: +leaguePrior.toFixed(1), isReal: false, breakdown: '' };
}

export function buildTeamStatMarkets(match) {
  const { sport, home, away, odds, analysis, leagueId } = match;
  const { poisson, tennisMarkov, smartTotal, smartProps, monteCarlo, liveIntel, omnisport, physics } = analysis;
  const hR = home.realStats || null;
  const aR = away.realStats || null;
  const rows = [];

  // 1. Primary Winner / PA Row
  const liveProb = liveIntel?.liveWinProbPct ?? analysis.probPct;
  const favDisplay = liveIntel?.liveFavName ?? analysis.favName;
  const calTag = analysis.calibrationInfo ? ` · ${analysis.calibrationInfo.label}` : '';
  rows.push({
    key: 'winner',
    icon: '🏆',
    name: sport === 'soccer' ? 'Ganador / PA 90\'' : 'Ganador (ML / PA)',
    dir: 'pick',
    line: null,
    pickLabel: analysis.recAction,
    projection: liveIntel
      ? `VIVO ${home.score}-${away.score} · ${favDisplay} (${liveProb}%)`
      : analysis.paProbPct
      ? `Est. ${analysis.probPct}% · PA ${analysis.paProbPct}%`
      : `Est. ${analysis.probPct}% · Proy. ${monteCarlo?.favWinPct ?? analysis.probPct}%`,
    probPct: liveProb,
    detail: `~${analysis.estOdds.toFixed(2)}x${calTag}`,
    sealable: false,
  });

  // -----------------------------------------------------------------------
  // SOCCER: Goles, BTTS, Tiros Totales, Tiros al Arco, Córners, Tarjetas, Pases/Posesión
  // -----------------------------------------------------------------------
  if (sport === 'soccer' && poisson) {
    const expG = poisson.expectedTotal;
    if (smartTotal) {
      rows.push({
        key: 'goals',
        icon: '⚽',
        name: 'Goles Totales',
        dir: smartTotal.dir,
        line: smartTotal.line,
        pickLabel: smartTotal.label,
        projection: liveIntel?.projFinalGoals ? `VIVO proy. ~${liveIntel.projFinalGoals} goles` : `Dixon-Coles ~${expG} goles (Top ${poisson.topScores[0].score})`,
        probPct: smartTotal.probPct,
        detail: `↑1.5: ${poisson.over15Pct}% · ↑2.5: ${poisson.over25Pct}%`,
        sealable: false,
      });
    }

    const bttsYes = poisson.bttsPct >= 50;
    rows.push({
      key: 'btts',
      icon: '🤝',
      name: 'Ambos Anotan (BTTS)',
      dir: bttsYes ? 'yes' : 'no',
      line: null,
      pickLabel: bttsYes ? 'Ambos Anotan — Sí' : 'Ambos Anotan — No',
      projection: `Sí ${poisson.bttsPct}% / No ${(100 - poisson.bttsPct).toFixed(1)}%`,
      probPct: bttsYes ? poisson.bttsPct : +(100 - poisson.bttsPct).toFixed(1),
      detail: `0-0: ${poisson.zeroZeroPct}%`,
      sealable: true,
    });

    // Total Shots (Real Per-Team ESPN Shots + Exact Negative Binomial!)
    const priorShots = 21.5 + (expG - 2.3) * 3.8 + (omnisport?.isWomens ? 2.2 : 0);
    const blShots = blendRealTeamSum(hR?.shotsPG, aR?.shotsPG, priorShots, 44, 12);
    const expShots = blShots.val;
    const shotLine = Math.max(16.5, Math.floor(expShots - 2.5) + 0.5);
    const curShots = liveIntel?.shotsH != null && liveIntel?.shotsA != null ? liveIntel.shotsH + liveIntel.shotsA : null;
    const pShots = curShots !== null && curShots > shotLine ? 99.0 : negBinomOverProb(expShots, shotLine, 0.032);
    rows.push({
      key: 'shots',
      icon: '🎯',
      name: 'Tiros Totales',
      dir: 'over',
      line: shotLine,
      pickLabel: `↑ ${shotLine} Tiros`,
      projection: curShots !== null ? `VIVO: ${curShots} tiros (${liveIntel.shotsH}-${liveIntel.shotsA})` : `Est. ~${expShots} remates${blShots.isReal ? ` (${blShots.breakdown})` : ''}`,
      probPct: pShots,
      detail: blShots.isReal ? '📡 Stats reales · NegBinom' : 'Modelo liga · NegBinom',
      sealable: true,
    });

    // Shots on Target (Real Per-Team ESPN SOT + Exact Negative Binomial!)
    const priorSot = expShots * 0.345 + (expG - 2.4) * 0.9;
    const blSot = blendRealTeamSum(hR?.sotPG, aR?.sotPG, priorSot, 18, 4);
    const expSot = blSot.val;
    const sotLine = Math.max(4.5, Math.floor(expSot - 1.4) + 0.5);
    const curSot = liveIntel?.sotH != null && liveIntel?.sotA != null ? liveIntel.sotH + liveIntel.sotA : null;
    const pSot = curSot !== null && curSot > sotLine ? 99.0 : negBinomOverProb(expSot, sotLine, 0.045);
    rows.push({
      key: 'sot',
      icon: '🥅',
      name: 'Tiros al Arco (SOG)',
      dir: 'over',
      line: sotLine,
      pickLabel: `↑ ${sotLine} al Arco`,
      projection: curSot !== null ? `VIVO: ${curSot} al arco (${liveIntel.sotH}-${liveIntel.sotA})` : `Est. ~${expSot} al arco${blSot.isReal ? ` (${blSot.breakdown})` : ''}`,
      probPct: pSot,
      detail: blSot.isReal ? '📡 Stats reales · NegBinom' : 'Remates a puerta · NegBinom',
      sealable: true,
    });

    // Corners (Real Per-Team ESPN Corners + Match-Differentiated Tempo Prior + Exact Negative Binomial!)
    const tModCard = computeSoccerMatchTempoModifiers(match, poisson, analysis.probPct, omnisport);
    const priorCorn = Math.max(6.8, Math.min(13.2, 9.2 + (expG - 2.4) * 1.15 + tModCard.cornerAdj));
    const blCorn = blendRealTeamSum(hR?.cornersPG, aR?.cornersPG, priorCorn, 17, 5);
    const expCorn = blCorn.val;
    const cornLine = smartProps?.corners?.line ?? Math.max(6.5, Math.floor(expCorn - 2.0) + 0.5);
    const curCorn = liveIntel?.cornH != null && liveIntel?.cornA != null ? liveIntel.cornH + liveIntel.cornA : null;
    const pCorn = curCorn !== null && curCorn > cornLine ? 99.0 : negBinomOverProb(expCorn, cornLine, 0.055);
    rows.push({
      key: 'corners',
      icon: '🚩',
      name: 'Tiros de Esquina',
      dir: 'over',
      line: cornLine,
      pickLabel: `↑ ${cornLine} Córners`,
      projection: curCorn !== null ? `VIVO: ${curCorn} córners (${liveIntel.cornH}-${liveIntel.cornA})` : `Est. ~${expCorn} córners${blCorn.isReal ? ` (${blCorn.breakdown})` : ''}`,
      probPct: pCorn,
      detail: blCorn.isReal ? '📡 Stats reales · NegBinom' : 'Ritmo equipo/liga · NegBinom',
      sealable: false,
    });

    // Cards (Real Team Yellows + Context-Differentiated Intensity + Exact Overdispersed Negative Binomial!)
    const cardMult = LEAGUE_CARD_PROFILE[leagueId] ?? 0.98;
    const priorCards = Math.max(2.3, Math.min(6.6, 4.05 * cardMult + tModCard.cardAdj));
    const blCards = blendRealTeamSum(hR?.yellowsPG, aR?.yellowsPG, priorCards, 8.5, 1.8);
    const expCards = blCards.val;
    const cardLine = smartProps?.cards?.line ?? 2.5;
    const pCards = negBinomOverProb(expCards, cardLine, 0.095);
    const cardCtxTag = omnisport?.isDerby
      ? ' (🔥 Clásico)'
      : tModCard.isRelegationBattle
      ? ' (🆘 Descenso)'
      : tModCard.isTopClash
      ? ' (🏆 Choque Top)'
      : '';
    rows.push({
      key: 'cards',
      icon: '🟨',
      name: 'Tarjetas Totales',
      dir: 'over',
      line: cardLine,
      pickLabel: `↑ ${cardLine} Tarjetas`,
      projection: `Est. ~${expCards} tarjetas${cardCtxTag}`,
      probPct: pCards,
      detail: blCards.isReal ? '📡 Disciplina real · NegBinom' : 'Contexto/liga · NegBinom',
      sealable: false,
    });

    // Passes / Possession (Real Team Passes & Possession + Student-t!)
    const priorPasses = 740 + (analysis.probPct - 50) * 2.4 + (expG - 2.3) * 20;
    const blPasses = blendRealTeamSum(hR?.passesPG, aR?.passesPG, priorPasses, 1250, 420);
    const expPasses = Math.round(blPasses.val);
    const passLine = Math.round((expPasses - 75) / 10) * 10 - 0.5;
    const favPossReal =
      analysis.favSide === 'home' && hR?.possessionPct && aR?.possessionPct
        ? Math.round((hR.possessionPct / (hR.possessionPct + aR.possessionPct)) * 100)
        : analysis.favSide === 'away' && hR?.possessionPct && aR?.possessionPct
        ? Math.round((aR.possessionPct / (hR.possessionPct + aR.possessionPct)) * 100)
        : Math.min(68, Math.round(50 + (analysis.probPct - 50) * 0.34));
    const pPasses = studentTOverPct(expPasses, passLine, 96);
    rows.push({
      key: 'passes',
      icon: '👟',
      name: 'Pases y Posesión',
      dir: 'over',
      line: passLine,
      pickLabel: `↑ ${passLine} Pases (${analysis.favName} ~${favPossReal}% pos.)`,
      projection: liveIntel?.possH != null ? `VIVO Pos.: ${Math.round(liveIntel.possH)}%-${Math.round(liveIntel.possA)}%` : `Est. ~${expPasses} pases prec.`,
      probPct: pPasses,
      detail: blPasses.isReal || hR?.possessionPct ? '📡 Posesión real del equipo' : 'Ritmo de circulación',
      sealable: true,
    });
  }

  // -----------------------------------------------------------------------
  // BASKETBALL (NBA / EUROLEAGUE / NCAAB / NCAAW): Puntos, Rebotes, Asistencias, Triples (3PM)
  // -----------------------------------------------------------------------
  else if (sport === 'nba' || sport === 'euroleague' || sport === 'ncaab' || sport === 'ncaaw') {
    const realPtsSum = hR?.ptsPG && aR?.ptsPG ? +(hR.ptsPG + aR.ptsPG).toFixed(1) : null;
    const fallbackBase =
      sport === 'euroleague'
        ? 162.5
        : match.leagueId === 'fiba'
        ? 164.5
        : match.leagueId === 'wnba'
        ? 161.5
        : sport === 'nba'
        ? 224.5
        : sport === 'ncaaw'
        ? 136
        : 145;
    const kpTot = analysis.kenpom?.expTotal;
    const standingTot =
      home.standing?.avgPF && away.standing?.avgPF
        ? +((home.standing.avgPF + away.standing.avgPA + away.standing.avgPF + home.standing.avgPA) / 2).toFixed(1)
        : null;
    // Slight matchup-specific pace delta from win-rate gap so zero-odds G League/FIBA never clone identical numbers
    const recGapAdj =
      analysis.homeWinRatioPct != null && analysis.awayWinRatioPct != null
        ? +(((analysis.homeWinRatioPct + analysis.awayWinRatioPct - 100) / 100) * 6.5).toFixed(1)
        : 0;
    const baseTot =
      smartTotal?.projected ??
      (odds.overUnder && realPtsSum
        ? +(odds.overUnder * 0.72 + realPtsSum * 0.28).toFixed(1)
        : odds.overUnder ??
          realPtsSum ??
          standingTot ??
          (kpTot && Math.abs(kpTot - fallbackBase) < 28 ? kpTot : +(fallbackBase + recGapAdj).toFixed(1)));

    const hasSmartPts = Boolean(smartTotal && smartTotal.line !== undefined);
    const liveProjTot = liveIntel?.projFinalTotal ?? null;
    const refTot = liveProjTot ?? baseTot;
    let totLine;
    let totDir;
    let totProb;
    if (hasSmartPts) {
      totLine = smartTotal.line;
      totDir = smartTotal.dir;
      totProb = smartTotal.probPct;
    } else {
      const cushion = sport === 'nba' ? 4.5 : 3.5;
      totLine = Math.floor(refTot - cushion) + 0.5;
      totDir = 'over';
      totProb = studentTOverPct(refTot, totLine, sport === 'nba' ? 18.4 : 15.2);
    }
    const hasRealTotalBasis =
      Boolean(smartTotal) ||
      typeof odds.overUnder === 'number' ||
      realPtsSum !== null ||
      standingTot !== null ||
      (analysis.homeWinRatioPct != null && analysis.awayWinRatioPct != null);

    if (hasRealTotalBasis) {
      rows.push({
        key: 'points',
        icon: '🎯',
        name: 'Puntos Totales',
        dir: totDir,
        line: totLine,
        pickLabel: smartTotal ? smartTotal.label : `Proy. ~${baseTot} Pts`,
        projection: liveIntel?.projFinalTotal
          ? `VIVO ritmo proy. ~${liveIntel.projFinalTotal} pts`
          : realPtsSum
          ? `Real ${hR.ptsPG}+${aR.ptsPG} → ~${baseTot} pts`
          : `Modelo ~${baseTot} pts`,
        probPct: totProb,
        detail: odds.overUnder ? `Línea ${odds.overUnder} · Proyección SportIQ` : 'Ritmo anotador · Proyección SportIQ',
        sealable: false,
      });
    }

    const paceRatio = baseTot / (sport === 'euroleague' ? 162.5 : sport === 'nba' ? 225 : sport === 'ncaaw' ? 136 : 145);
    const b2bDamp = (home.isB2B || away.isB2B) ? 0.96 : 1.0;

    // Total Rebounds (V14 Calibrated: real D1 NCAAB avg ~65.5, NCAAW ~69.5, NBA ~86.5 + realistic safety cushion!)
    const priorReb = (sport === 'nba' ? 86.5 : sport === 'ncaaw' ? 69.5 : 65.5) * (0.65 + 0.35 * paceRatio);
    const blReb = blendRealTeamSum(hR?.rebPG, aR?.rebPG, priorReb, 118, 48);
    const expReb = blReb.val;
    const rebLine = Math.floor(expReb - (sport === 'nba' ? 9.5 : 8.5)) + 0.5;
    const curReb = liveIntel?.hEff?.reb != null && liveIntel?.aEff?.reb != null ? liveIntel.hEff.reb + liveIntel.aEff.reb : null;
    const pReb = curReb !== null && curReb > rebLine ? 99.0 : negBinomOverProb(expReb, rebLine, 0.014);
    rows.push({
      key: 'rebounds',
      icon: '💪',
      name: 'Rebotes Totales',
      dir: 'over',
      line: rebLine,
      pickLabel: `↑ ${rebLine} Rebotes`,
      projection: curReb !== null ? `VIVO: ${curReb} reb (${liveIntel.hEff.reb}-${liveIntel.aEff.reb})` : `Est. ~${expReb} reb${blReb.isReal ? ` (${blReb.breakdown})` : ''}`,
      probPct: pReb,
      detail: blReb.isReal ? '📡 Rebotes reales · NegBinom' : 'Tablero · NegBinom',
      sealable: true,
    });

    // Total Assists (REAL Per-Team ESPN Assists + Negative Binomial!)
    const priorAst = (sport === 'nba' ? 52.5 : sport === 'ncaaw' ? 27.5 : 27.0) * paceRatio * b2bDamp;
    const blAst = blendRealTeamSum(hR?.astPG, aR?.astPG, priorAst, 74, 16);
    const expAst = +(blAst.val * b2bDamp).toFixed(1);
    const astLine = Math.floor(expAst - (sport === 'nba' ? 5.0 : 3.5)) + 0.5;
    const curAst = liveIntel?.hEff?.ast != null && liveIntel?.aEff?.ast != null ? liveIntel.hEff.ast + liveIntel.aEff.ast : null;
    const pAst = curAst !== null && curAst > astLine ? 99.0 : negBinomOverProb(expAst, astLine, 0.015);
    rows.push({
      key: 'assists',
      icon: '🤝',
      name: 'Asistencias Totales',
      dir: 'over',
      line: astLine,
      pickLabel: `↑ ${astLine} Asistencias`,
      projection: curAst !== null ? `VIVO: ${curAst} ast (${liveIntel.hEff.ast}-${liveIntel.aEff.ast})` : `Est. ~${expAst} ast${blAst.isReal ? ` (${blAst.breakdown})` : ''}`,
      probPct: pAst,
      detail: blAst.isReal ? '📡 Asistencias reales por juego' : 'Ritmo de asistencias',
      sealable: true,
    });

    // Total 3-Pointers Made (REAL Per-Team ESPN 3PM + Exact Overdispersed Negative Binomial!)
    const prior3 = (sport === 'nba' ? 26.2 : sport === 'ncaaw' ? 12.4 : 14.8) * paceRatio * b2bDamp;
    const bl3 = blendRealTeamSum(hR?.threePMPG, aR?.threePMPG, prior3, 44, 6);
    const exp3 = +(bl3.val * b2bDamp).toFixed(1);
    const line3 = Math.floor(exp3 - (sport === 'nba' ? 3.5 : 2.5)) + 0.5;
    const cur3 = liveIntel?.hEff?.tpm != null && liveIntel?.aEff?.tpm != null ? liveIntel.hEff.tpm + liveIntel.aEff.tpm : null;
    const p3 = cur3 !== null && cur3 > line3 ? 99.0 : negBinomOverProb(exp3, line3, 0.032);
    rows.push({
      key: 'threes',
      icon: '🌀',
      name: 'Triples Anotados (3PM)',
      dir: 'over',
      line: line3,
      pickLabel: `↑ ${line3} Triples`,
      projection: cur3 !== null ? `VIVO: ${cur3} triples (${liveIntel.hEff.tpm}-${liveIntel.aEff.tpm})` : `Est. ~${exp3} 3PM${bl3.isReal ? ` (${bl3.breakdown})` : ''}`,
      probPct: p3,
      detail: bl3.isReal ? '📡 3PM reales · NegBinom' : 'Perímetro · NegBinom',
      sealable: true,
    });
  }

  // -----------------------------------------------------------------------
  // AMERICAN FOOTBALL (NFL / NCAAF): Puntos, Yardas Pase, Yardas Tierra
  // -----------------------------------------------------------------------
  else if (sport === 'nfl' || sport === 'ncaaf') {
    const baseTot = smartTotal?.projected ?? odds.overUnder ?? (sport === 'ncaaf' ? 52.5 : 44.5);
    const windPenalty = physics && !physics.isIndoor && physics.windKmh >= 22 ? 0.88 : 1.0;
    const domeBoost = physics?.isIndoor ? 1.05 : 1.0;

    if (smartTotal) {
      rows.push({
        key: 'points',
        icon: '🎯',
        name: 'Puntos Totales',
        dir: smartTotal.dir,
        line: smartTotal.line,
        pickLabel: smartTotal.label,
        projection: liveIntel?.projFinalTotal ? `VIVO proy. ~${liveIntel.projFinalTotal} pts` : `Clima adj. ~${baseTot} pts`,
        probPct: smartTotal.probPct,
        detail: `Línea ${smartTotal.line} · Proyección SportIQ`,
        sealable: false,
      });
    }

    const priorPass = (sport === 'ncaaf' ? 470 : 445) * (baseTot / 45) * windPenalty * domeBoost;
    const blPass = blendRealTeamSum(hR?.passYdsPG, aR?.passYdsPG, priorPass, 780, 220);
    const expPassYds = Math.round(blPass.val * windPenalty * domeBoost);
    const passLine = Math.round((expPassYds - 55) / 5) * 5 - 0.5;
    rows.push({
      key: 'passes',
      icon: '🏈',
      name: 'Yardas de Pase Totales',
      dir: 'over',
      line: passLine,
      pickLabel: `↑ ${passLine} Yds Pase`,
      projection: `Est. ~${expPassYds} yds aéreas${blPass.isReal ? ` (${blPass.breakdown})` : ''}${windPenalty < 1 ? ' · viento' : ''}`,
      probPct: studentTOverPct(expPassYds, passLine, 70),
      detail: blPass.isReal ? '📡 Ataque aéreo real' : 'Proyección aérea',
      sealable: true,
    });

    const priorRush = (sport === 'ncaaf' ? 285 : 230) * (windPenalty < 1 ? 1.12 : 1.0);
    const blRush = blendRealTeamSum(hR?.rushYdsPG, aR?.rushYdsPG, priorRush, 560, 120);
    const expRushYds = Math.round(blRush.val * (windPenalty < 1 ? 1.12 : 1.0));
    const rushLine = Math.round((expRushYds - 35) / 5) * 5 - 0.5;
    rows.push({
      key: 'rebounds',
      icon: '🏃',
      name: 'Yardas Terrestres',
      dir: 'over',
      line: rushLine,
      pickLabel: `↑ ${rushLine} Yds Tierra`,
      projection: `Est. ~${expRushYds} yds tierra${blRush.isReal ? ` (${blRush.breakdown})` : ''}`,
      probPct: studentTOverPct(expRushYds, rushLine, 48),
      detail: blRush.isReal ? '📡 Juego terrestre real' : 'Proyección terrestre',
      sealable: false,
    });
  }

  // -----------------------------------------------------------------------
  // NHL: Goles Totales, Tiros a Portería (SOG)
  // -----------------------------------------------------------------------
  else if (sport === 'nhl') {
    if (smartTotal) {
      rows.push({
        key: 'points',
        icon: '🏒',
        name: 'Goles Totales NHL',
        dir: smartTotal.dir,
        line: smartTotal.line,
        pickLabel: smartTotal.label,
        projection: liveIntel?.projFinalGoals ? `VIVO proy. ~${liveIntel.projFinalGoals} goles` : `Porteros adj. ~${smartTotal.projected}`,
        probPct: smartTotal.probPct,
        detail: match.nhlGoalies?.home ? `${match.nhlGoalies.home.svPct}% vs ${match.nhlGoalies.away?.svPct ?? '?'}% SV` : 'Varianza portero',
        sealable: false,
      });
    }
    const blSog = blendRealTeamSum(hR?.shotsPG, aR?.shotsPG, 59.5, 78, 44);
    const expSog = blSog.val;
    const sogLine = Math.floor(expSog - 5.5) + 0.5;
    rows.push({
      key: 'sot',
      icon: '🎯',
      name: 'Tiros a Portería (SOG)',
      dir: 'over',
      line: sogLine,
      pickLabel: `↑ ${sogLine} Tiros (SOG)`,
      projection: `Est. ~${expSog} SOG${blSog.isReal ? ` (${blSog.breakdown})` : ''}`,
      probPct: negBinomOverProb(expSog, sogLine, 0.015),
      detail: blSog.isReal ? '📡 SOG reales · NegBinom' : 'Volumen hielo · NegBinom',
      sealable: true,
    });
  }

  // -----------------------------------------------------------------------
  // TENNIS: Juegos Totales, Sets (2-0 vs 3 Sets)
  // -----------------------------------------------------------------------
  else if (sport === 'tennis' && tennisMarkov) {
    if (smartTotal) {
      rows.push({
        key: 'games',
        icon: '🎾',
        name: 'Juegos Totales',
        dir: smartTotal.dir,
        line: smartTotal.line,
        pickLabel: smartTotal.label,
        projection: `Markov ~${tennisMarkov.expectedGames} juegos`,
        probPct: smartTotal.probPct,
        detail: match.surface || 'Pista Dura',
        sealable: false,
      });
    }
    rows.push({
      key: 'sets',
      icon: '📊',
      name: 'Sets del Partido',
      dir: tennisMarkov.fav20Pct >= 55 ? 'under' : 'over',
      line: 2.5,
      pickLabel: tennisMarkov.fav20Pct >= 55 ? `Favorito 2-0 (${tennisMarkov.fav20Pct}%)` : `Partido peleado · 3 Sets (${tennisMarkov.threeSetsPct}%)`,
      projection: `2-0: ${tennisMarkov.fav20Pct}% · 3er Set: ${tennisMarkov.threeSetsPct}%`,
      probPct: Math.max(tennisMarkov.fav20Pct, tennisMarkov.threeSetsPct),
      detail: 'Cadena de Markov',
      sealable: false,
    });
  }

  // -----------------------------------------------------------------------
  // MLB & UFC
  // -----------------------------------------------------------------------
  else if (sport === 'mlb') {
    const baseRuns = smartTotal?.projected ?? odds.overUnder ?? 8.5;
    rows.push({
      key: 'points',
      icon: '⚾',
      name: 'Carreras Totales',
      dir: smartTotal?.dir || 'over',
      line: smartTotal?.line || 7.5,
      pickLabel: smartTotal?.label || `Proy. ~${baseRuns} carreras`,
      projection: `Aire ρ=${physics?.airDensityRho ?? 1.225} kg/m³`,
      probPct: smartTotal?.probPct || 62,
      detail: 'Balística + abridores',
      sealable: false,
    });
  } else if (sport === 'ufc') {
    rows.push({
      key: 'points',
      icon: '🥊',
      name: 'Método de Victoria',
      dir: (monteCarlo?.finishPct ?? 52) >= 50 ? 'over' : 'under',
      line: 2.5,
      pickLabel: (monteCarlo?.finishPct ?? 52) >= 50 ? `Finalización KO/Sub (${monteCarlo?.finishPct ?? 52}%)` : `Decisión de Jueces (${monteCarlo?.decisionPct ?? 48}%)`,
      projection: `KO/Sub ${monteCarlo?.finishPct ?? 52}% vs Dec ${monteCarlo?.decisionPct ?? 48}%`,
      probPct: Math.max(monteCarlo?.finishPct ?? 52, monteCarlo?.decisionPct ?? 48),
      detail: home.splitRecord || 'MMA',
      sealable: false,
    });
  } else if (sport === 'rugby' || sport === 'lacrosse' || sport === 'volleyball') {
    const isVb = sport === 'volleyball';
    const isLax = sport === 'lacrosse';
    const hasBasis =
      typeof odds.overUnder === 'number' ||
      Boolean(home.standing?.avgPF && away.standing?.avgPF) ||
      (analysis.homeWinRatioPct != null && analysis.awayWinRatioPct != null);
    if (hasBasis) {
      const recAdj =
        analysis.homeWinRatioPct != null && analysis.awayWinRatioPct != null
          ? +(((analysis.homeWinRatioPct + analysis.awayWinRatioPct - 100) / 100) * (isVb ? 0.35 : isLax ? 2.4 : 4.8)).toFixed(1)
          : 0;
      const baseTot =
        smartTotal?.projected ??
        odds.overUnder ??
        (home.standing?.avgPF && away.standing?.avgPF
          ? +((home.standing.avgPF + away.standing.avgPA + away.standing.avgPF + home.standing.avgPA) / 2).toFixed(1)
          : +((isVb ? 3.8 : isLax ? 22.5 : 46.5) + recAdj).toFixed(1));
      const line = isVb ? 3.5 : Math.floor(baseTot - (isLax ? 2.0 : 3.5)) + 0.5;
      const sd = isVb ? 0.9 : isLax ? 4.2 : 12.5;
      const unit = isVb ? 'Sets' : isLax ? 'Goles' : 'Pts';
      const pOver = studentTOverPct(baseTot, line, sd);
      rows.push({
        key: isVb ? 'sets' : 'points',
        icon: isVb ? '🏐' : isLax ? '🥍' : '🏉',
        name: isVb ? 'Sets Totales' : isLax ? 'Goles Totales' : 'Puntos Totales',
        dir: pOver >= 50 ? 'over' : 'under',
        line,
        pickLabel: `${pOver >= 50 ? '↑' : '↓'} ${line} ${unit}`,
        projection: `Proy. ~${Number(baseTot).toFixed(1)} ${unit.toLowerCase()}`,
        probPct: Math.max(pOver, +(100 - pOver).toFixed(1)),
        detail: odds.overUnder ? `Línea ${odds.overUnder}` : 'Eficiencia de equipos',
        sealable: false,
      });
    }
  }

  // V17: Etiqueta explícita "Recomendado (+ / -)" para TODAS las filas de TODOS los deportes (cero confusión de si es + o -)
  const unitForRow = (row) => {
    if (row.key === 'goals') return 'Goles';
    if (row.key === 'shots') return 'Tiros';
    if (row.key === 'sot') return sport === 'nhl' ? 'Tiros SOG' : 'Al Arco';
    if (row.key === 'corners') return 'Córners';
    if (row.key === 'cards') return 'Tarjetas';
    if (row.key === 'passes') return sport === 'nfl' || sport === 'ncaaf' ? 'Yds Pase' : 'Pases';
    if (row.key === 'rebounds') return sport === 'nfl' || sport === 'ncaaf' ? 'Yds Tierra' : 'Rebotes';
    if (row.key === 'assists') return 'Asistencias';
    if (row.key === 'threes') return 'Triples';
    if (row.key === 'games') return 'Juegos';
    if (row.key === 'sets') return 'Sets';
    if (row.key === 'points') {
      if (sport === 'nhl') return 'Goles';
      if (sport === 'mlb') return 'Carreras';
      if (sport === 'ufc') return 'Rounds';
      return 'Puntos';
    }
    return '';
  };

  for (const r of rows) {
    if (r.key === 'winner') {
      if (sport === 'soccer' && analysis.probPct < 74 && poisson) {
        const dcP = analysis.favSide === 'home' ? poisson.doubleChance1XPct : poisson.doubleChanceX2Pct;
        if (dcP >= 70) {
          r.recommendedPick = analysis.favSide === 'home' ? `1X ${home.name} / Empate` : `X2 ${away.name} / Empate`;
          r.recTone = 'pick';
          r.recSub = 'Doble Oportunidad';
          continue;
        }
      }
      r.recommendedPick = `Gana ${favDisplay}`;
      r.recTone = 'pick';
      r.recSub = sport === 'soccer' ? 'PA / 90\'' : 'Moneyline / PA';
    } else if (r.key === 'btts') {
      r.recommendedPick = r.dir === 'yes' ? '+ Ambos Anotan (SÍ)' : '- Ambos Anotan (NO)';
      r.recTone = r.dir === 'yes' ? 'over' : 'under';
      r.recSub = r.dir === 'yes' ? 'Los 2 meten gol' : 'Al menos 1 en cero';
    } else if (r.key === 'sets') {
      r.recommendedPick = r.dir === 'under' ? '- 2.5 Sets (2-0)' : '+ 2.5 Sets (3 Sets)';
      r.recTone = r.dir === 'under' ? 'under' : 'over';
      r.recSub = r.dir === 'under' ? 'Menos de 2.5' : 'Más de 2.5';
    } else if (sport === 'ufc' && r.key === 'points') {
      r.recommendedPick = r.dir === 'over' ? '- 2.5 Rounds (KO/Sub)' : '+ 2.5 Rounds (Decisión)';
      r.recTone = r.dir === 'over' ? 'under' : 'over';
      r.recSub = r.dir === 'over' ? 'Termina antes' : 'Llega a tarjetas';
    } else if (r.line !== null && r.line !== undefined) {
      const sign = r.dir === 'under' ? '-' : '+';
      const unit = unitForRow(r);
      r.recommendedPick = `${sign} ${r.line} ${unit}`.trim();
      r.recTone = r.dir === 'under' ? 'under' : 'over';
      r.recSub = r.dir === 'under' ? 'Poner en MENOS' : 'Poner en MÁS';
    } else {
      r.recommendedPick = r.pickLabel;
      r.recTone = 'pick';
      r.recSub = '';
    }
  }

  return rows;
}

function buildCardMetrics(match) {
  const { sport, home, away, analysis } = match;
  const { poisson, tennisMarkov, smartTotal, smartProps, monteCarlo, biomechanics, liveIntel } = analysis;

  if (match.state === 'in' && liveIntel?.metrics?.length) {
    return liveIntel.metrics.slice(0, 4);
  }

  if (sport === 'soccer' && poisson) {
    const cornerStr = smartProps?.corners ? `↑${smartProps.corners.line}` : 'Moderado';
    const cardStr = smartProps?.cards ? `↑${smartProps.cards.line}` : 'Estándar';
    return [
      { label: 'xG Poisson', val: `${poisson.lambdaHome} - ${poisson.lambdaAway}` },
      { label: 'Top Marcador', val: `${poisson.topScores[0].score} (${poisson.topScores[0].pct}%)` },
      { label: '↑1.5 / BTTS', val: `${poisson.over15Pct}% · ${poisson.bttsPct}%` },
      { label: 'Córn · Tarj', val: `${cornerStr} · ${cardStr}` },
    ];
  }

  if (sport === 'tennis' && tennisMarkov) {
    return [
      { label: 'Markov 2-0', val: `${tennisMarkov.fav20Pct}%` },
      { label: '3er Set', val: `${tennisMarkov.threeSetsPct}%` },
      { label: 'Juegos Est.', val: `~${tennisMarkov.expectedGames}` },
      { label: 'Superficie', val: match.surface || 'Pista Dura' },
    ];
  }

  if (sport === 'ufc') {
    return [
      { label: 'Prob. Est.', val: `${analysis.probPct}%` },
      { label: 'Escenario', val: `${monteCarlo?.favWinPct ?? analysis.probPct}%` },
      { label: 'Fin / Dec', val: `${monteCarlo?.finishPct ?? 52}% / ${monteCarlo?.decisionPct ?? 48}%` },
      { label: 'Categoría', val: home.splitRecord || 'MMA' },
    ];
  }

  if (sport === 'nhl' && match.nhlGoalies?.home && match.nhlGoalies?.away) {
    const gH = match.nhlGoalies.home;
    const gA = match.nhlGoalies.away;
    return [
      { label: 'Portero Loc', val: `${gH.name.split(' ').pop()} ${gH.svPct}%` },
      { label: 'Portero Vis', val: `${gA.name.split(' ').pop()} ${gA.svPct}%` },
      { label: 'Total Proy.', val: smartTotal ? `${smartTotal.label} (${smartTotal.probPct}%)` : `~${monteCarlo?.totalP50 ?? 6}` },
      { label: 'GAA Comb.', val: `${gH.gaa} · ${gA.gaa}` },
    ];
  }

  if (sport === 'mlb' && home.pitcher && away.pitcher) {
    return [
      { label: 'Abridor Loc', val: `${home.pitcher.name.split(' ').pop()} (${home.pitcher.era ?? 'N/D'})` },
      { label: 'Abridor Vis', val: `${away.pitcher.name.split(' ').pop()} (${away.pitcher.era ?? 'N/D'})` },
      { label: 'Total Proy.', val: smartTotal ? `${smartTotal.label} (${smartTotal.probPct}%)` : `~${monteCarlo?.totalP50 ?? 8.5}` },
      { label: 'Condición', val: analysis.physics?.isIndoor ? 'Techado' : `${analysis.physics?.windKmh ?? 0} km/h` },
    ];
  }

  const ratioStr =
    home.standing?.rank && away.standing?.rank
      ? `#${home.standing.rank} vs #${away.standing.rank}`
      : analysis.homeWinRatioPct !== null && analysis.awayWinRatioPct !== null
      ? `${analysis.homeWinRatioPct}% · ${analysis.awayWinRatioPct}%`
      : home.record && away.record
      ? `${home.record} · ${away.record}`
      : 'Temporada';

  const marginVal =
    typeof monteCarlo?.expMargin === 'number'
      ? `${analysis.favName.split(' ').pop()} +${Math.abs(monteCarlo.expMargin).toFixed(1)}`
      : `${analysis.probPct}%`;

  const totalVal = smartTotal
    ? `${smartTotal.label} (${smartTotal.probPct}%)`
    : monteCarlo?.totalP50
    ? `~${monteCarlo.totalP50} (P50)`
    : 'Sin línea';

  const fatH = biomechanics?.home?.fatigueIndex ?? 22;
  const fatA = biomechanics?.away?.fatigueIndex ?? 22;
  const fatVal = home.isB2B || away.isB2B ? `⚡ B2B (${fatH} vs ${fatA})` : `Fatiga ${fatH} · ${fatA}`;

  return [
    { label: 'Margen IA', val: marginVal },
    { label: 'Total Proy.', val: totalVal },
    { label: 'Ratio W%', val: ratioStr },
    { label: 'Biomecánica', val: fatVal },
  ];
}

// =========================================================================
// LOAD ALL 57 PRIORITY LEAGUES + WORLDWIDE SOCCER/ALL SWEEP + FULL D1 NCAAB/NCAAW + NCAAF + UFC
// =========================================================================
function getScoreboardExtraParams(league) {
  if (league.sport === 'ncaab' || league.sport === 'ncaaw') return '&groups=50&limit=400';
  if (league.sport === 'ncaaf') return '&groups=80&limit=300';
  return '&limit=200';
}

const SEASON_SLUG_TO_CODE = [
  [/english-premier-league/, 'eng.1'],
  [/english-league-championship/, 'eng.2'],
  [/english-league-one/, 'eng.3'],
  [/english-league-two/, 'eng.4'],
  [/english-national-league/, 'eng.5'],
  [/english-fa-cup/, 'eng.fa'],
  [/english-carabao|league-cup/, 'eng.league_cup'],
  [/scottish-premiership/, 'sco.1'],
  [/scottish-championship/, 'sco.2'],
  [/spanish-laliga-2|segunda/, 'esp.2'],
  [/spanish-laliga|primera-division/, 'esp.1'],
  [/italian-serie-b/, 'ita.2'],
  [/italian-serie-a/, 'ita.1'],
  [/german-2-bundesliga/, 'ger.2'],
  [/german-bundesliga/, 'ger.1'],
  [/french-ligue-2/, 'fra.2'],
  [/french-ligue-1/, 'fra.1'],
  [/portuguese-liga|primeira-liga/, 'por.1'],
  [/dutch-eredivisie/, 'ned.1'],
  [/belgian-pro-league|jupiler/, 'bel.1'],
  [/turkish-super-lig/, 'tur.1'],
  [/greek-super-league/, 'gre.1'],
  [/swiss-super-league/, 'sui.1'],
  [/austrian-bundesliga/, 'aut.1'],
  [/mexican-liga-bbva-mx|liga-mx/, 'mex.1'],
  [/argentine-liga|superliga/, 'arg.1'],
  [/brazilian-serie-a|brasileirao/, 'bra.1'],
  [/major-league-soccer|\bmls\b/, 'usa.1'],
  [/saudi-pro-league/, 'ksa.1'],
  [/uefa-champions-league/, 'uefa.champions'],
  [/uefa-europa-conference/, 'uefa.europa.conf'],
  [/uefa-europa-league/, 'uefa.europa'],
  [/africa-cup-of-nations|afcon/, 'caf.nations'],
  [/australian-a-league/, 'aus.1'],
  [/israeli-premier/, 'isr.1'],
  [/northern-ireland|nifl/, 'nir.1'],
  [/welsh-premier|cymru/, 'wal.1'],
];

// Exact ESPN numeric league IDs embedded in ev.uid ("s:600~l:XXXX~e:...") for soccer/all events whose season.slug is generic ("regular-season")
const ESPN_SOCCER_UID_LEAGUE_MAP = {
  700: 'eng.1',
  3914: 'eng.2',
  3915: 'eng.3',
  3916: 'eng.4',
  3917: 'eng.5',
  735: 'sco.1',
  3940: 'sco.2',
  3901: 'bel.1',
  3931: 'ita.2',
  730: 'ita.1',
  740: 'esp.1',
  710: 'ger.1',
  720: 'fra.1',
  750: 'ned.1',
  760: 'por.1',
  3906: 'aus.1',
  18992: 'aus.w.1',
  4005: 'crc.1',
  770: 'usa.1',
  2197: 'mex.1',
  2313: 'ksa.1',
  780: 'tur.1',
};

const GENERIC_STAGE_SLUG_RE = /^(?:regular[-_ ]season|first[-_ ]phase|second[-_ ]phase|group[-_ ]stage|league[-_ ]stage|knockout|playoffs?|finals?|apertura|clausura|club[-_ ]friendly|friendly)/i;

function extractLeagueSlugFromSoccerEvent(ev) {
  // 1) Exact numeric league ID from ESPN UID (most reliable across soccer/all!)
  const uidM = String(ev.uid || '').match(/~l:(\d+)~/);
  if (uidM && ESPN_SOCCER_UID_LEAGUE_MAP[uidM[1]]) {
    return ESPN_SOCCER_UID_LEAGUE_MAP[uidM[1]];
  }
  for (const lk of ev.links || []) {
    const m = String(lk.href || '').match(/\/league\/([^/?#]+)/i);
    if (m) return m[1].toLowerCase();
  }
  const sSlug = String(ev.season?.slug || '').toLowerCase();
  if (sSlug) {
    for (const [re, code] of SEASON_SLUG_TO_CODE) {
      if (re.test(sSlug)) return code;
    }
    const clean = sSlug.replace(/^\d{4}(?:-\d{2,4})?-/, '').trim();
    if (clean && !GENERIC_STAGE_SLUG_RE.test(clean)) return clean;
  }
  return '';
}

// Core soccer leagues queried individually for full DraftKings Open->Close sharp steam & odds;
// all other 50+ world soccer leagues (Asia, Africa, Europe 2nd div, LatAm, Women's) are captured in 4 fast requests via soccer/all!
const DIRECT_ODDS_SOCCER_IDS = new Set([
  'mex.1', 'eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1',
  'uefa.champions', 'uefa.europa', 'uefa.europa.conf',
  'conmebol.libertadores', 'conmebol.sudamericana', 'concacaf.champions',
  'ned.1', 'por.1', 'arg.1', 'bra.1', 'usa.1', 'ksa.1',
  'eng.2', 'esp.copa_del_rey', 'fra.coupe_de_france', 'eng.fa', 'eng.league_cup',
]);

export async function loadAllMatches(onProgress = () => {}, selfCalModel = null, onPartialMatches = null) {
  await detectLocalProxy();

  const dates = [
    { key: 'today', ymd: getDateYYYYMMDD(0), label: 'Hoy' },
    { key: 'tomorrow', ymd: getDateYYYYMMDD(1), label: 'Mañana' },
    { key: 'day2', ymd: getDateYYYYMMDD(2), label: 'Pasado' },
  ];

  onProgress('Escaneando partidos en vivo mundiales, líneas Open→Close, bajas y rankings...');

  // WAVE 0: Run lightweight metadata + standings IN PARALLEL (cuts 6-10s off cold start!)
  const [nbaInj, nflInj, nhlInj, mlbInj, tennisRankings, b2bSet, bulkStandings] = await Promise.all([
    fetchLeagueInjuries('basketball/nba'),
    fetchLeagueInjuries('football/nfl'),
    fetchLeagueInjuries('hockey/nhl'),
    fetchLeagueInjuries('baseball/mlb'),
    fetchTennisRankings(),
    fetchYesterdayTeamIds(),
    fetchBulkStandings(LEAGUES.filter((l) => l.path !== 'euroleague/official').map((l) => l.path)),
  ]);

  const injBySport = { nba: nbaInj, nfl: nflInj, nhl: nhlInj, mlb: mlbInj };

  const allMatches = [];
  const seenUids = new Set();
  const seenEventKeys = new Set();

  // Extended 6-day window (+3, +4, +5 days -> covers Boxing Day Dec 26-28 & full weekend slates across ALL sports!)
  const extendedDates = [
    ...dates,
    { key: 'week', ymd: getDateYYYYMMDD(3), label: 'Próximos días' },
    { key: 'week', ymd: getDateYYYYMMDD(4), label: 'Próximos días' },
    { key: 'week', ymd: getDateYYYYMMDD(5), label: 'Próximos días' },
  ];
  const EXTENDED_SPORTS = new Set(['nfl', 'ncaaf', 'nhl', 'nba', 'rugby', 'volleyball', 'lacrosse', 'ufc']);

  // Direct leagues = ALL non-soccer sports + Top 23 odds-rich soccer leagues (+ soccer/all global sweep for ALL 70+ world soccer leagues!)
  const directLeagues = LEAGUES.filter((l) => l.sport !== 'soccer' || DIRECT_ODDS_SOCCER_IDS.has(l.id));
  const leagueStats = { ok: 0, fail: 0, total: directLeagues.length + 1 };
  let completed = 0;

  const pushMatchUnique = (m) => {
    if (!m) return;
    const evKey = `${m.sport}:${m.espnEventId}:${m.compId || ''}`;
    if (seenUids.has(m.uid) || seenEventKeys.has(evKey)) return;
    seenUids.add(m.uid);
    seenEventKeys.add(evKey);
    allMatches.push(m);
  };

  // Helper to convert Official EuroLeague API games into 100% standard SportIQ analyzed matches
  const fetchEuroleagueMatches = async (league) => {
    const isHttpsPublic = location.protocol === 'https:' && location.hostname !== '127.0.0.1' && location.hostname !== 'localhost';
    let games = [];
    if (isHttpsPublic) {
      const d = await fetchJSON('/api/euroleague', 12000, 1);
      games = Array.isArray(d?.games) ? d.games : [];
    } else if (hasLocalProxy) {
      const now = new Date();
      const sYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
      const rawUrl = `https://api-live.euroleague.net/v2/competitions/E/seasons/E${sYear}/games?limit=400`;
      const d = await fetchJSON(rawUrl, 12000, 1);
      const list = Array.isArray(d?.data) ? d.data : [];
      const nowMs = now.getTime();
      games = list
        .filter((g) => {
          const ms = new Date(g.utcDate || g.date || 0).getTime();
          return Number.isFinite(ms) && ms >= nowMs - 86400000 && ms <= nowMs + 6 * 86400000;
        })
        .map((g) => ({
          id: String(g.identifier || g.id || g.gameCode),
          roundName: g.roundName || 'Euroliga',
          utcDate: g.utcDate || g.date,
          state: g.played ? 'post' : 'pre',
          statusDetail: g.played ? 'Final' : g.roundName || 'Programado',
          venueName: g.venue?.name || 'Pabellón Euroliga',
          venueCity: g.venue?.address || '',
          home: {
            code: g.local?.club?.code || '',
            name: g.local?.club?.editorialName || g.local?.club?.name || 'Local',
            fullName: g.local?.club?.name || 'Local',
            logo: g.local?.club?.images?.crest || '',
            score: g.played ? String(g.local?.score ?? '') : '',
            record: '',
            rank: null,
            form: '',
          },
          away: {
            code: g.road?.club?.code || '',
            name: g.road?.club?.editorialName || g.road?.club?.name || 'Visita',
            fullName: g.road?.club?.name || 'Visita',
            logo: g.road?.club?.images?.crest || '',
            score: g.played ? String(g.road?.score ?? '') : '',
            record: '',
            rank: null,
            form: '',
          },
        }));
    }

    for (const g of games) {
      let dk = 'week';
      try {
        const dp = new Intl.DateTimeFormat('en-CA', { timeZone: APP_CONFIG.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(g.utcDate));
        const ymd = `${dp.find((p) => p.type === 'year').value}${dp.find((p) => p.type === 'month').value}${dp.find((p) => p.type === 'day').value}`;
        if (ymd === getDateYYYYMMDD(0)) dk = 'today';
        else if (ymd === getDateYYYYMMDD(1)) dk = 'tomorrow';
        else if (ymd === getDateYYYYMMDD(2)) dk = 'day2';
      } catch {
        // default week
      }
      const match = {
        uid: `euroleague_${g.id}`,
        espnEventId: String(g.id),
        leagueId: league.id,
        leagueLabel: league.label,
        leaguePath: league.path,
        sport: 'euroleague',
        emoji: '🏀',
        dayKey: g.state === 'in' ? 'today' : dk,
        dateISO: g.utcDate,
        timeLocal: formatLocalTime(g.utcDate),
        state: g.state,
        statusDetail: g.statusDetail || g.roundName || '',
        liveClock: '',
        livePeriod: 0,
        situation: null,
        liveDetails: [],
        broadcast: 'EuroLeague TV',
        venue: { name: g.venueName || 'Pabellón Euroliga', city: g.venueCity || '', state: '', country: 'Europa', indoor: true, neutral: false },
        home: {
          id: g.home.code || g.home.name,
          name: g.home.name,
          fullName: g.home.fullName,
          abbr: g.home.code,
          logo: g.home.logo,
          score: g.home.score,
          linescores: [],
          statsMap: {},
          topLeaders: [],
          rank: g.home.rank || null,
          record: g.home.record || '',
          splitRecord: '',
          form: g.home.form || '',
          injuries: [],
          leaderNames: [],
          standing: null,
          pitcher: null,
          isB2B: false,
          oddsDec: null,
        },
        away: {
          id: g.away.code || g.away.name,
          name: g.away.name,
          fullName: g.away.fullName,
          abbr: g.away.code,
          logo: g.away.logo,
          score: g.away.score,
          linescores: [],
          statsMap: {},
          topLeaders: [],
          rank: g.away.rank || null,
          record: g.away.record || '',
          splitRecord: '',
          form: g.away.form || '',
          injuries: [],
          leaderNames: [],
          standing: null,
          pitcher: null,
          isB2B: false,
          oddsDec: null,
        },
        odds: { provider: '', homeDec: null, awayDec: null, drawDec: null, spread: null, overUnder: null, details: '', lineMovement: null, liveCurrent: null },
        weather: null,
      };
      pushMatchUnique(analyzeMatch(match));
    }
  };

  // WAVE 1: Controlled 6-worker pool across ALL 14 sports (gentle concurrency prevents ESPN CDN burst throttling!)
  await runPool(directLeagues, 6, async (league) => {
    const injMap = injBySport[league.sport] || new Map();

    if (league.sport === 'euroleague') {
      try {
        await fetchEuroleagueMatches(league);
        leagueStats.ok++;
      } catch {
        leagueStats.fail++;
      }
    } else if (league.sport === 'tennis') {
      try {
        const data = await fetchJSON(`${ESPN_SITE}/${league.path}/scoreboard`, 14000, 1);
        for (const d of dates) {
          const parsed = parseTennisEvents(data, league, d.key, d.ymd, tennisRankings);
          for (const m of parsed) pushMatchUnique(m);
        }
        leagueStats.ok++;
      } catch {
        leagueStats.fail++;
      }
    } else if (league.sport === 'ufc') {
      try {
        const data = await fetchJSON(`${ESPN_SITE}/${league.path}/scoreboard`, 14000, 1);
        const parsed = parseUfcEvents(data, league, extendedDates);
        for (const m of parsed) pushMatchUnique(m);
        leagueStats.ok++;
      } catch {
        leagueStats.fail++;
      }
    } else {
      let anyOk = false;
      const extra = getScoreboardExtraParams(league);
      const sportDates = EXTENDED_SPORTS.has(league.sport) ? extendedDates : dates;
      const fetchTasks = [
        { dayKey: 'yesterday', url: `${ESPN_SITE}/${league.path}/scoreboard?dates=${getDateYYYYMMDD(-1)}${extra}` },
        ...sportDates.map((d) => ({
          dayKey: d.key,
          url: `${ESPN_SITE}/${league.path}/scoreboard?dates=${d.ymd}${extra}`,
        })),
      ];
      // Only query un-dated scoreboard for in-season US major leagues (strict time-window gate in parseTeamEvent blocks any stale event!)
      if (['nba', 'ncaab', 'ncaaw', 'nhl', 'nfl', 'ncaaf'].includes(league.sport)) {
        fetchTasks.unshift({
          dayKey: 'today',
          url: `${ESPN_SITE}/${league.path}/scoreboard?${extra.replace(/^&/, '')}`,
        });
      }

      // Run a league's day slices sequentially inside its worker slot to keep active sockets lean
      for (const { dayKey, url } of fetchTasks) {
        try {
          const data = await fetchJSON(url, 14000, 1);
          anyOk = true;
          for (const ev of data.events || []) {
            try {
              const m = parseTeamEvent(ev, league, dayKey, injMap, b2bSet, bulkStandings.get(league.path) || null);
              pushMatchUnique(m);
            } catch {
              // Isolate single malformed event so remaining league games always load!
            }
          }
        } catch {
          // Ignore single-day miss
        }
      }
      if (anyOk) leagueStats.ok++;
      else leagueStats.fail++;
    }

    completed++;
    onProgress(`Analizando ligas mundiales (${completed}/${leagueStats.total} bloques · ${allMatches.length} partidos)...`);
    // Progressive UI render: show first matches in ~3 seconds so the user never stares at an empty spinner!
    if (typeof onPartialMatches === 'function' && (completed === 12 || completed === 30) && allMatches.length > 0) {
      try {
        onPartialMatches([...allMatches].sort((a, b) => b.analysis.probPct - a.analysis.probPct));
      } catch {
        // Non-blocking
      }
    }
  });

  // WAVE 2: Worldwide Global Soccer Catch-All Sweep (soccer/all) across FULL 6-day window (today + tomorrow + day2 + days 3-5 incl. Boxing Day/weekend!)
  try {
    const globalSoccerTasks = [
      { dayKey: 'today', url: `${ESPN_SITE}/soccer/all/scoreboard?limit=300` },
      ...extendedDates.map((d) => ({
        dayKey: d.key,
        url: `${ESPN_SITE}/soccer/all/scoreboard?dates=${d.ymd}&limit=300`,
      })),
    ];
    let globalOk = false;
    await runPool(globalSoccerTasks, 5, async ({ dayKey, url }) => {
      try {
        const data = await fetchJSON(url, 15000, 1);
        globalOk = true;
        for (const ev of data.events || []) {
          const evKey = `soccer:${ev.id}:`;
          if (seenEventKeys.has(evKey)) continue;
          const slug = extractLeagueSlugFromSoccerEvent(ev);
          const dynLeague = resolveSoccerLeagueMeta(slug);
          const m = parseTeamEvent(ev, dynLeague, dayKey, new Map(), b2bSet, bulkStandings.get(dynLeague.path) || null);
          pushMatchUnique(m);
        }
      } catch {
        // Ignore single slice error
      }
    });
    if (globalOk) leagueStats.ok++;
    else leagueStats.fail++;
  } catch {
    leagueStats.fail++;
  }

  allMatches.sort((a, b) => {
    const diff = b.analysis.probPct - a.analysis.probPct;
    if (Math.abs(diff) >= 0.5) return diff;
    return (b.analysis.optimalPlay?.probPct || 0) - (a.analysis.optimalPlay?.probPct || 0);
  });

  // PHASE 2.5: Hydrate Official NHL Starting/Backup Goalies (SV% & GAA via api-web.nhle.com!)
  onProgress('Consultando porteros oficiales NHL (SV%, GAA, GSAx)...');
  await hydrateNhlGoalies(allMatches);

  // PHASE 2.6: V12 Real Per-Team ESPN Stats (Rebounds, Assists, 3PM, Shots, Corners, Passes, Yards!)
  const teamStatsMeta = await hydrateRealTeamStats(allMatches, onProgress);

  // PHASE 2.7: V12 Own 15-Minute Line-Movement / Sharp Steam Tracker
  const steamMeta = recordAndAnalyzeLineSnapshots(allMatches);

  // PHASE 2.8: V12 Student-t Blowout Star-Rest & European/Continental Rotation Detector
  detectScheduleAndBlowoutIntel(allMatches);

  // PHASE 2.9: V12 Empirical Bayes Platt / Temperature Self-Calibration from REAL 7-Day History!
  const calMeta = applySelfCalibrationToMatches(allMatches, selfCalModel);

  // Rebuild smartTotal (now with REAL team PPG!), cardMetrics & statMarkets with NegBinom + Student-t + Self-Calibration!
  for (const m of allMatches) {
    if (m.sport !== 'soccer' && m.sport !== 'tennis' && typeof m.odds?.overUnder === 'number') {
      const rebuilt = computeSmartTotalsAndProps(
        m,
        m.analysis.probPct,
        m.analysis.poisson,
        m.analysis.tennisMarkov,
        null,
        null,
        m.analysis.physics
      );
      if (rebuilt.smartTotal) m.analysis.smartTotal = rebuilt.smartTotal;
    }
    m.analysis.cardMetrics = buildCardMetrics(m);
    m.analysis.statMarkets = buildTeamStatMarkets(m);
  }

  // PHASE 3: Hydrate real-time atmospheric physics (ALL live outdoor games FIRST + top 65 upcoming outdoor games!)
  onProgress('Calculando física atmosférica ρ, viento balístico, xG en vivo y telemetría de todos los partidos...');
  const liveOutdoor = allMatches.filter((m) => m.state === 'in' && !m.venue.indoor && !INDOOR_SPORTS.has(m.sport));
  const preOutdoor = allMatches.filter((m) => m.state === 'pre' && !m.venue.indoor && !INDOOR_SPORTS.has(m.sport)).slice(0, 65);
  const weatherTargets = [...liveOutdoor, ...preOutdoor];

  // Process in quick batches of 18 so browser stays snappy & Open-Meteo city cache deduplicates cleanly
  for (let i = 0; i < weatherTargets.length; i += 18) {
    const batch = weatherTargets.slice(i, i + 18);
    await Promise.allSettled(
      batch.map(async (m) => {
        const w = await fetchMatchWeather(m);
        m.weather = w;
        if (w?.available) {
          m.analysis.physics = computeAtmosphericPhysics(w, m.sport);
          m.analysis.omnisport = computeOmnisportIntelligence(m, {
            physics: m.analysis.physics,
            probPct: m.analysis.probPct,
            favSide: m.analysis.favSide,
            vigPct: m.analysis.vigPct,
            steamSignal: m.analysis.steamSignal,
          });
          m.analysis.biomechanics = {
            home: computeBiomechanicalProfile(m.home, null, w, false, m.sport),
            away: computeBiomechanicalProfile(m.away, null, w, true, m.sport),
          };
          const baseTactics = buildTacticalDecisions(
            m,
            m.analysis.physics,
            m.analysis.biomechanics.home,
            m.analysis.biomechanics.away,
            null,
            null
          );
          m.analysis.tacticalDecisions = m.analysis.liveIntel?.liveVerdict
            ? [m.analysis.liveIntel.liveVerdict, ...baseTactics]
            : baseTactics;
          m.analysis.confidencePct = Math.min(98, m.analysis.confidencePct + 3);
          m.analysis.searchIndex += ' ' + normalizeSearchText(w.summary);
        }
        if (w?.alerts?.length) {
          for (const al of w.alerts) {
            if (!m.analysis.risks.includes(al)) m.analysis.risks.push(al);
          }
          if (!w.isIndoor && (w.rainProb >= 65 || (w.elevation && w.elevation >= 2000) || w.tempC >= 34)) {
            m.analysis.probPct = +Math.max(50, m.analysis.probPct - 2.0).toFixed(1);
            m.analysis.tier = getTier(m.analysis.probPct);
            m.analysis.ev = computeEVandKelly(m.analysis.probPct, m.analysis.estOdds, APP_CONFIG.defaultBankroll);
          }
        }
        // Recompute weather-sensitive smartTotal (e.g. cold/windy outdoor NFL & NCAAF games!)
        if ((m.sport === 'nfl' || m.sport === 'ncaaf') && typeof m.odds?.overUnder === 'number') {
          const rebuilt = computeSmartTotalsAndProps(
            m,
            m.analysis.probPct,
            m.analysis.poisson,
            m.analysis.tennisMarkov,
            null,
            null,
            m.analysis.physics
          );
          if (rebuilt.smartTotal) m.analysis.smartTotal = rebuilt.smartTotal;
        }
        m.analysis.cardMetrics = buildCardMetrics(m);
        m.analysis.statMarkets = buildTeamStatMarkets(m);
      })
    );
  }

  allMatches.sort((a, b) => b.analysis.probPct - a.analysis.probPct);

  return {
    matches: allMatches,
    leagueStats,
    quantMeta: {
      hydratedTeamsMatches: teamStatsMeta.hydratedMatches,
      steamTracked: steamMeta.trackedGames,
      steamMoves: steamMeta.detectedMoves,
      calibratedMatches: calMeta.calibratedCount,
    },
    fetchedAt: new Date(),
  };
}
