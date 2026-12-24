// SportIQ 24/7 v9 APEX — Specialized Quant Engines:
//  1) Bulk League Standings Hydrator (GF/GA, Pythagorean Power, Table Rank & Motivation across ALL Leagues)
//  2) Official NHL API Goalie Telemetry (Starter vs Backup SV%, GAA & GSAx Proxy via api-web.nhle.com)
//  3) MLB Probable Starting Pitchers Extractor (ERA, Record & Run-Prevention Edge)
//  4) Full ATP / WTA / Challenger / ITF Surface Markov Calculator (Hold%, Break%, Tie-Break%, 18.5-24.5 Games & +EV)

import { APP_CONFIG } from './config.js';
import { clampProb, powerVigFreeProbs, normalCDF, computeEVandKelly } from './math.js';
import { pythagoreanWinPct } from './physics.js';

const ESPN_V2 = 'https://site.api.espn.com/apis/v2/sports';
const NHL_API = 'https://api-web.nhle.com/v1';

const bulkStandingsCache = new Map(); // leaguePath -> { ts, map }
const nhlGoalieCache = new Map(); // triCode -> { ts, data }
const CACHE_TTL_MS = 30 * 60 * 1000;

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchJsonDirectOrProxy(url, preferProxy = false, timeoutMs = 8500) {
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

  const isVercelPublic =
    location.protocol === 'https:' &&
    location.hostname !== '127.0.0.1' &&
    location.hostname !== 'localhost' &&
    !location.hostname.endsWith('netlify.app');

  if (preferProxy && isLocalServer()) {
    try { return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url)); } catch { /* fallback */ }
  }
  // Route api-web.nhle.com and optional ESPN standings via /api/espn?soft=1 on Vercel (avoids browser CORS/404 console noise!)
  if (isVercelPublic && /^https:\/\/(api-web\.nhle\.com|site(?:\.web)?\.api\.espn\.com)\//.test(url)) {
    const d = await tryFetch(`/api/espn?soft=1&url=${encodeURIComponent(url)}`);
    if (d && d.ok === false && d.upstreamStatus) throw new Error('soft_miss');
    return d;
  }
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    if (isVercelPublic && /^https:\/\/(site(\.web)?\.api\.espn\.com|api-web\.nhle\.com)\//.test(url)) {
      return await tryFetch(`/api/espn?url=${encodeURIComponent(url)}`);
    }
    throw new Error('fetch_failed');
  }
}

// =========================================================================
// 1. BULK LEAGUE STANDINGS HYDRATOR (1 CALL PER LEAGUE -> ALL TEAMS GF/GA/RANK!)
// =========================================================================
const STANDINGS_PRIORITY_PATHS = [
  'soccer/mex.1', 'soccer/eng.1', 'soccer/eng.2', 'soccer/esp.1', 'soccer/esp.2',
  'soccer/ita.1', 'soccer/ita.2', 'soccer/ger.1', 'soccer/ger.2', 'soccer/fra.1',
  'soccer/ned.1', 'soccer/por.1', 'soccer/bel.1', 'soccer/sco.1', 'soccer/tur.1',
  'soccer/gre.1', 'soccer/sui.1', 'soccer/aut.1', 'soccer/arg.1', 'soccer/bra.1',
  'soccer/ecu.1', 'soccer/bol.1', 'soccer/usa.1', 'soccer/ksa.1', 'soccer/jpn.1',
  'soccer/chn.1', 'soccer/aus.1', 'soccer/rsa.1', 'soccer/eng.w.1', 'soccer/fra.w.1',
  'soccer/uefa.champions', 'soccer/uefa.europa', 'soccer/afc.champions', 'soccer/caf.champions',
  'basketball/nba', 'hockey/nhl', 'football/nfl', 'baseball/mlb',
];

export async function fetchBulkStandings(activePaths = []) {
  const targets = Array.from(new Set([...STANDINGS_PRIORITY_PATHS, ...activePaths]))
    .filter((p) => p && !p.startsWith('tennis/') && !p.startsWith('mma/') && p !== 'soccer/all' && !p.includes('cup') && !p.includes('copa') && !p.includes('pokal') && !p.includes('coupe') && !p.includes('fa'));

  const resultByLeague = new Map();
  const now = Date.now();
  const capped = targets.slice(0, 26);

  // Controlled 6-worker concurrency pool so standings never flood browser sockets on Netlify/mobile!
  let idx = 0;
  const runWorker = async () => {
    while (idx < capped.length) {
      const leaguePath = capped[idx++];
      const cached = bulkStandingsCache.get(leaguePath);
      if (cached && now - cached.ts < CACHE_TTL_MS) {
        resultByLeague.set(leaguePath, cached.map);
        continue;
      }

      try {
        const data = await fetchJsonDirectOrProxy(`${ESPN_V2}/${leaguePath}/standings`, false, 9000);
        const map = new Map();
        const sportKey = leaguePath.startsWith('soccer/')
          ? 'soccer'
          : leaguePath.includes('nba')
          ? 'nba'
          : leaguePath.includes('nhl')
          ? 'nhl'
          : leaguePath.includes('nfl')
          ? 'nfl'
          : leaguePath.includes('mlb')
          ? 'mlb'
          : 'ncaab';

        const walkGroups = (node) => {
          if (!node) return;
          const entries = node.standings?.entries || [];
          const totalTeams = entries.length || 20;
          entries.forEach((entry, i) => {
            const tid = String(entry.team?.id || '');
            if (!tid) return;
            const getNum = (names) => {
              for (const nm of names) {
                const s = (entry.stats || []).find((x) => x.name === nm || x.type === nm);
                if (s !== undefined && s !== null) {
                  const v = typeof s.value === 'number' ? s.value : parseFloat(s.displayValue);
                  if (Number.isFinite(v)) return v;
                }
              }
              return null;
            };
            const getStr = (names) => {
              for (const nm of names) {
                const s = (entry.stats || []).find((x) => x.name === nm || x.type === nm);
                if (s?.displayValue) return String(s.displayValue);
              }
              return '';
            };

            const wins = getNum(['wins']) ?? 0;
            const losses = getNum(['losses']) ?? 0;
            const ties = getNum(['ties']) ?? 0;
            const gp = getNum(['gamesPlayed']) ?? (wins + losses + ties);
            const pf = getNum(['pointsFor']);
            const pa = getNum(['pointsAgainst']);
            const avgPF = getNum(['avgPointsFor']) ?? (pf !== null && gp > 0 ? +(pf / gp).toFixed(2) : null);
            const avgPA = getNum(['avgPointsAgainst']) ?? (pa !== null && gp > 0 ? +(pa / gp).toFixed(2) : null);
            const rank = getNum(['rank', 'playoffSeed']) ?? (i + 1);
            const pythWinPct = avgPF !== null && avgPA !== null && gp >= 3 ? pythagoreanWinPct(avgPF, avgPA, sportKey) : null;

            map.set(tid, {
              rank: Math.round(rank),
              totalTeams,
              gp,
              wins,
              losses,
              ties,
              points: getNum(['points']),
              avgPF,
              avgPA,
              diffPerGame: avgPF !== null && avgPA !== null ? +(avgPF - avgPA).toFixed(2) : null,
              streak: getStr(['streak']),
              pythWinPct,
            });
          });
          for (const ch of node.children || []) walkGroups(ch);
        };
        walkGroups(data);

        if (map.size > 0) {
          bulkStandingsCache.set(leaguePath, { ts: now, map });
          resultByLeague.set(leaguePath, map);
        }
      } catch {
        // Non-fatal — league may not publish standings
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, capped.length) }, runWorker));
  return resultByLeague;
}

// =========================================================================
// 2. OFFICIAL NHL GOALIE TELEMETRY (Starter vs B2B Backup SV% & GAA!)
// =========================================================================
const ESPN_TO_NHL_TRI = {
  LA: 'LAK', LAK: 'LAK',
  SJ: 'SJS', SJS: 'SJS',
  NJ: 'NJD', NJD: 'NJD',
  TB: 'TBL', TBL: 'TBL',
  WSH: 'WSH', WAS: 'WSH',
  MON: 'MTL', MTL: 'MTL',
  CLB: 'CBJ', CBJ: 'CBJ',
  NAS: 'NSH', NSH: 'NSH',
  CAL: 'CGY', CGY: 'CGY',
  FLO: 'FLA', FLA: 'FLA',
  VEG: 'VGK', VGK: 'VGK',
  UTAH: 'UTA', UTA: 'UTA',
  WIN: 'WPG', WPG: 'WPG',
  STL: 'STL',
};

function toNhlTriCode(abbr) {
  const clean = String(abbr || '').toUpperCase().trim();
  return ESPN_TO_NHL_TRI[clean] || clean;
}

export async function fetchNhlTeamGoalies(teamAbbr) {
  const tri = toNhlTriCode(teamAbbr);
  if (!tri || tri.length < 2) return null;

  const now = Date.now();
  const cached = nhlGoalieCache.get(tri);
  if (cached && now - cached.ts < CACHE_TTL_MS) return cached.data;

  try {
    const data = await fetchJsonDirectOrProxy(`${NHL_API}/club-stats/${tri}/now`, true, 8000);
    const goalies = (data.goalies || [])
      .filter((g) => (g.gamesPlayed || 0) >= 1)
      .map((g) => {
        const sv = Number(g.savePercentage || 0);
        const gaa = Number(g.goalsAgainstAverage || 0);
        return {
          name: `${g.firstName?.default || ''} ${g.lastName?.default || ''}`.trim() || 'Portero NHL',
          gp: g.gamesPlayed || 0,
          gs: g.gamesStarted || g.gamesPlayed || 0,
          wins: g.wins || 0,
          svPct: +(sv * 100).toFixed(1),
          svRaw: sv,
          gaa: +gaa.toFixed(2),
          // Approximate Goals Saved Above League-Average (0.903 SV%) per 30 shots!
          gsaxPerGame: +((sv - 0.903) * 30).toFixed(2),
        };
      })
      .sort((a, b) => b.gs - a.gs || b.gp - a.gp);

    if (!goalies.length) return null;
    const starter = goalies[0];
    const backup = goalies[1] || goalies[0];
    const out = { tri, starter, backup, all: goalies.slice(0, 3) };
    nhlGoalieCache.set(tri, { ts: now, data: out });
    return out;
  } catch {
    return null;
  }
}

export async function hydrateNhlGoalies(matches) {
  // Only pro NHL teams exist in api-web.nhle.com (exclude NCAA college hockey to prevent 404s!)
  const nhlGames = (matches || []).filter((m) => m.leagueId === 'nhl' && m.state !== 'post');
  if (!nhlGames.length) return;

  const uniqueAbbrs = new Set();
  for (const m of nhlGames) {
    if (m.home.abbr) uniqueAbbrs.add(m.home.abbr);
    if (m.away.abbr) uniqueAbbrs.add(m.away.abbr);
  }

  const goalieByAbbr = new Map();
  const abbrArr = Array.from(uniqueAbbrs).slice(0, isLocalServer() ? 32 : 10);
  let gIdx = 0;
  const gWorker = async () => {
    while (gIdx < abbrArr.length) {
      const ab = abbrArr[gIdx++];
      const g = await fetchNhlTeamGoalies(ab);
      if (g) goalieByAbbr.set(ab, g);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, abbrArr.length) }, gWorker));

  for (const m of nhlGames) {
    const hG = goalieByAbbr.get(m.home.abbr);
    const aG = goalieByAbbr.get(m.away.abbr);
    if (!hG && !aG) continue;

    // Pick projected goalie: Backup when B2B (~85% empirical rate), Starter when rested!
    const projHome = hG ? (m.home.isB2B ? hG.backup : hG.starter) : null;
    const projAway = aG ? (m.away.isB2B ? aG.backup : aG.starter) : null;

    m.nhlGoalies = {
      home: projHome ? { ...projHome, role: m.home.isB2B ? 'Suplente (B2B)' : 'Titular' } : null,
      away: projAway ? { ...projAway, role: m.away.isB2B ? 'Suplente (B2B)' : 'Titular' } : null,
    };

    if (projHome && projAway && m.analysis) {
      const svGap = +(projHome.svPct - projAway.svPct).toFixed(1);
      const betterSide = svGap >= 0 ? 'home' : 'away';
      const betterName = betterSide === 'home' ? projHome.name : projAway.name;
      const betterTeam = betterSide === 'home' ? m.home.name : m.away.name;
      if (Math.abs(svGap) >= 0.8) {
        const msg = `🥅 Ventaja Portería NHL: ${betterName} (${betterTeam}, ${(betterSide === 'home' ? projHome.svPct : projAway.svPct)}% SV · GAA ${(betterSide === 'home' ? projHome.gaa : projAway.gaa)}) supera por +${Math.abs(svGap)}% SV%`;
        if (betterSide === m.analysis.favSide) {
          m.analysis.reasons.unshift(msg);
          m.analysis.confidencePct = Math.min(92, m.analysis.confidencePct + 6);
        } else {
          m.analysis.risks.unshift(`🥅 Alerta Portero Rival: ${betterName} (${betterTeam}) tiene mejor SV% (+${Math.abs(svGap)}%)`);
        }
      }
      // Adjust expected total slightly based on combined goalie GAA
      const avgGaa = (projHome.gaa + projAway.gaa) / 2;
      if (m.analysis.smartTotal && avgGaa > 0) {
        const gaaDelta = +(avgGaa - 2.95).toFixed(2);
        m.analysis.nhlGoalieSummary = `🥅 ${projHome.name} (${projHome.svPct}% SV) vs ${projAway.name} (${projAway.svPct}% SV)`;
        if (Math.abs(gaaDelta) >= 0.2) {
          m.analysis.smartTotal.projected = +(m.analysis.smartTotal.projected + gaaDelta * 0.7).toFixed(1);
        }
      }
    }
  }
}

// =========================================================================
// 3. MLB PROBABLE STARTING PITCHERS EXTRACTOR
// =========================================================================
export function extractMlbProbablePitcher(competitor) {
  const prob = competitor?.probables?.[0];
  if (!prob?.athlete) return null;
  const stats = prob.statistics || [];
  const eraObj = stats.find((s) => /era/i.test(s.name || s.abbreviation || ''));
  const era = eraObj ? parseFloat(eraObj.displayValue ?? eraObj.value) : null;
  return {
    name: prob.athlete.shortName || prob.athlete.displayName || 'Abridor',
    record: prob.record || '',
    era: Number.isFinite(era) ? +era.toFixed(2) : null,
  };
}

// =========================================================================
// 4. TENNIS SURFACE MARKOV LAB (ATP / WTA / CHALLENGER / ITF — ANY 2 PLAYERS!)
// =========================================================================
export function computeTennisSurfaceMarkovLab(input) {
  const playerA = String(input.playerA || 'Jugador A').trim();
  const playerB = String(input.playerB || 'Jugador B').trim();
  const tour = String(input.tour || 'ATP').toUpperCase() === 'WTA' ? 'WTA' : 'ATP';
  const surface = String(input.surface || 'hard').toLowerCase(); // hard | indoor | clay | grass
  const altitudeM = Math.max(0, Number(input.altitudeM) || 0);
  const windKmh = Math.max(0, Number(input.windKmh) || 0);
  const oddsA = Number(input.oddsA) > 1.01 ? Number(input.oddsA) : null;
  const oddsB = Number(input.oddsB) > 1.01 ? Number(input.oddsB) : null;
  const rankA = Number(input.rankA) > 0 ? Number(input.rankA) : null;
  const rankB = Number(input.rankB) > 0 ? Number(input.rankB) : null;
  const customHoldA = Number(input.holdA) > 30 && Number(input.holdA) < 98 ? Number(input.holdA) / 100 : null;
  const customHoldB = Number(input.holdB) > 30 && Number(input.holdB) < 98 ? Number(input.holdB) / 100 : null;

  // Empirical Tour + Surface Baseline Hold% (Tennis Abstract multi-year averages)
  const baseHoldBySurface = {
    ATP: { grass: 0.845, indoor: 0.832, hard: 0.802, clay: 0.764 },
    WTA: { grass: 0.725, indoor: 0.708, hard: 0.682, clay: 0.642 },
  };
  let baseHold = baseHoldBySurface[tour][surface] ?? baseHoldBySurface[tour].hard;

  // Atmospheric physics adjustments on service hold%
  if (altitudeM >= 1000) baseHold += Math.min(0.038, ((altitudeM - 600) / 1000) * 0.022);
  if (surface !== 'indoor' && windKmh >= 18) baseHold -= Math.min(0.045, ((windKmh - 14) / 10) * 0.018);

  // Derive true pre-match win probability from Power/Shin vig-free odds or log-ranking Elo
  let pMatchA = 0.5;
  let sourceMethod = 'Equilibrado (50/50)';
  let vigPct = null;

  if (oddsA && oddsB) {
    const vf = powerVigFreeProbs(oddsA, oddsB);
    if (vf) {
      pMatchA = vf.probA / 100;
      vigPct = vf.vigPct;
      sourceMethod = `De-Vig Power/Shin (Vig ${vf.vigPct}%)`;
    }
  } else if (oddsA) {
    pMatchA = clampProb((1 / oddsA) * 0.945, 0.06, 0.94);
    sourceMethod = 'Cuota Jugador A (sin vig est.)';
  } else if (rankA && rankB) {
    const logGap = Math.log2(rankB + 4) - Math.log2(rankA + 4);
    pMatchA = clampProb(1 / (1 + Math.exp(-logGap * 0.65)), 0.08, 0.92);
    sourceMethod = `Modelo Elo Log-Ranking (#${rankA} vs #${rankB})`;
  }

  // Blend custom Hold% edge if user entered player service hold%
  let holdA = customHoldA ?? clampProb(baseHold + (pMatchA - 0.5) * 0.22, 0.45, 0.95);
  let holdB = customHoldB ?? clampProb(baseHold - (pMatchA - 0.5) * 0.22, 0.45, 0.95);

  if (customHoldA && customHoldB) {
    const holdDelta = customHoldA - customHoldB;
    const holdImpliedA = clampProb(1 / (1 + Math.exp(-holdDelta * 8.2)), 0.06, 0.94);
    pMatchA = oddsA && oddsB ? pMatchA * 0.65 + holdImpliedA * 0.35 : holdImpliedA;
    sourceMethod += ' + Hold% Real';
  }

  // Exact Markov Best-of-3 Inversion: pMatch = ps^2 * (3 - 2*ps)
  const favIsA = pMatchA >= 0.5;
  const pFav = Math.max(pMatchA, 1 - pMatchA);
  let lo = 0.5, hi = 0.99;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (mid * mid * (3 - 2 * mid) < pFav) lo = mid;
    else hi = mid;
  }
  const psFav = (lo + hi) / 2;
  const prob20Fav = psFav * psFav;
  const prob02Dog = (1 - psFav) * (1 - psFav);
  const prob3Sets = 2 * psFav * (1 - psFav);

  // Average games per set driven by combined Hold% (higher hold% => longer sets & more Tie-Breaks!)
  const avgHold = (holdA + holdB) / 2;
  const holdGap = Math.abs(holdA - holdB);
  const avgGamesPerSet = Math.max(7.6, Math.min(10.8, 6.2 + avgHold * 4.55 - holdGap * 5.2));
  const exp2Sets = 2 * avgGamesPerSet;
  const exp3Sets = 3 * (avgGamesPerSet + 0.15);
  const expectedGames = +((prob20Fav + prob02Dog) * exp2Sets + prob3Sets * exp3Sets).toFixed(1);

  // Probability of at least 1 Tie-Break in the match (scales nonlinearly with avgHold)
  const tbPerSet = clampProb(Math.pow(avgHold, 4.8) * 0.65 - holdGap * 0.45, 0.04, 0.44);
  const expSets = 2 * (prob20Fav + prob02Dog) + 3 * prob3Sets;
  const tieBreakMatchPct = +((1 - Math.pow(1 - tbPerSet, expSets)) * 100).toFixed(1);

  // Over/Under exact probabilities for lines 18.5 .. 24.5
  const gameLines = [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5].map((ln) => {
    const pUnder2 = normalCDF((ln - exp2Sets) / 2.2);
    const pUnder3 = normalCDF((ln - exp3Sets) / 2.8);
    const underPct = +(((prob20Fav + prob02Dog) * pUnder2 + prob3Sets * pUnder3) * 100).toFixed(1);
    return {
      line: ln,
      overPct: +(100 - underPct).toFixed(1),
      underPct,
    };
  });

  const favName = favIsA ? playerA : playerB;
  const favOdds = favIsA ? oddsA : oddsB;
  const ev = favOdds ? computeEVandKelly(pFav * 100, favOdds, APP_CONFIG.defaultBankroll) : null;

  const bestGameLine =
    gameLines.find((g) => g.line === 21.5 && g.underPct >= 66)
      ? { label: `Menos de 21.5 Juegos`, pct: gameLines.find((g) => g.line === 21.5).underPct }
      : gameLines.find((g) => g.line === 19.5 && g.overPct >= 68)
      ? { label: `Más de 19.5 Juegos`, pct: gameLines.find((g) => g.line === 19.5).overPct }
      : { label: `Más de 20.5 Juegos`, pct: gameLines.find((g) => g.line === 20.5).overPct };

  return {
    playerA,
    playerB,
    tour,
    surface,
    sourceMethod,
    vigPct,
    favName,
    matchWinAPct: +(pMatchA * 100).toFixed(1),
    matchWinBPct: +((1 - pMatchA) * 100).toFixed(1),
    holdAPct: +(holdA * 100).toFixed(1),
    holdBPct: +(holdB * 100).toFixed(1),
    breakAPct: +((1 - holdB) * 100).toFixed(1),
    breakBPct: +((1 - holdA) * 100).toFixed(1),
    fav20Pct: +(prob20Fav * 100).toFixed(1),
    threeSetsPct: +(prob3Sets * 100).toFixed(1),
    tieBreakMatchPct,
    expectedGames,
    gameLines,
    bestGameLine,
    ev,
  };
}
