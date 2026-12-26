// SportIQ 24/7 v9 APEX — "Súper Jugador" Player Props Quantitative Engine
// Pulls REAL Last-10 Official Athlete Gamelogs from ESPN, calculates:
//  • 10-Game Mean, Median, StdDev, Last-5 Trend & Real Hit Rate (X/10)
//  • Teammate-OUT Usage Boost (+12% to +18% volume when a co-star is OUT!)
//  • B2B Fatigue Adjustment (-5%) & Blowout Garbage-Time Alert
//  • Interactive Custom Draftea Line Evaluator (Over/Under % + Real Hit Rate)

import { APP_CONFIG } from './config.js';
import { clampProb, negBinomOverProb, normalCDF, normalizeSearchText } from './math.js';

const ESPN_WEB_COMMON = 'https://site.web.api.espn.com/apis/common/v3/sports';
const ESPN_SITE_BASE = 'https://site.api.espn.com/apis/site/v2/sports';
const gamelogCache = new Map();
const soccerGkCache = new Map();
const CACHE_TTL = 20 * 60 * 1000;

async function fetchSoccerTeamGoalkeeperL10(leaguePath, teamId, teamName, teamSide) {
  if (!leaguePath || !teamId || leaguePath === 'soccer/all') return null;
  const cKey = `${leaguePath}::${teamId}`;
  const hit = soccerGkCache.get(cKey);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.data;

  try {
    const sch = await fetchGamelogJson(`${ESPN_SITE_BASE}/${leaguePath}/teams/${teamId}/schedule`, 8000);
    const done = (sch?.events || [])
      .filter((ev) => ev?.competitions?.[0]?.status?.type?.completed === true)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 8);
    if (!done.length) {
      soccerGkCache.set(cKey, { ts: Date.now(), data: null });
      return null;
    }

    const gkStatsById = new Map();
    const teamSaveFallback = [];

    for (let i = 0; i < done.length; i += 4) {
      const batch = done.slice(i, i + 4);
      await Promise.allSettled(
        batch.map(async (ev, bIdx) => {
          const sum = await fetchGamelogJson(`${ESPN_SITE_BASE}/${leaguePath}/summary?event=${ev.id}`, 8000).catch(() => null);
          if (!sum) return;

          // Derive team saves fallback from boxscore (saves or oppSOT - goalsConceded)
          let teamSavesVal = null;
          const bTeams = sum?.boxscore?.teams || [];
          const myTeamBox = bTeams.find((t) => String(t.team?.id) === String(teamId));
          const oppTeamBox = bTeams.find((t) => String(t.team?.id) !== String(teamId));
          const readStat = (tb, key) => {
            const st = (tb?.statistics || []).find((x) => String(x.name || '').toLowerCase() === key);
            const v = st ? parseFloat(st.displayValue) : NaN;
            return Number.isFinite(v) ? v : null;
          };
          teamSavesVal = readStat(myTeamBox, 'saves');
          if (teamSavesVal === null) {
            const oppSot = readStat(oppTeamBox, 'shotsontarget');
            const oppComp = (sum?.header?.competitions?.[0]?.competitors || []).find((c) => String(c.id) !== String(teamId));
            const oppGoals = oppComp ? parseInt(oppComp.score, 10) : NaN;
            if (oppSot !== null && Number.isFinite(oppGoals)) {
              teamSavesVal = Math.max(0, oppSot - oppGoals);
            }
          }
          if (teamSavesVal !== null) {
            teamSaveFallback.push({ idx: i + bIdx, val: teamSavesVal, evId: String(ev.id) });
          }

          const rosBlock = (sum?.rosters || []).find((rb) => String(rb.team?.id) === String(teamId));
          const gkEntry = (rosBlock?.roster || []).find(
            (p) => p.starter && /^g$/i.test(p.position?.abbreviation || '')
          );
          if (!gkEntry?.athlete?.id) return;

          const aid = String(gkEntry.athlete.id);
          let sv = null;
          for (const ps of gkEntry.stats || []) {
            const pn = String(ps.name || '').toLowerCase();
            const pa = String(ps.abbreviation || '').toUpperCase();
            if (pn === 'saves' || pa === 'SV') {
              const v = parseFloat(ps.displayValue);
              if (Number.isFinite(v)) sv = v;
            }
          }
          if (sv === null) sv = teamSavesVal;
          if (sv === null) return;

          if (!gkStatsById.has(aid)) {
            gkStatsById.set(aid, {
              id: aid,
              name: gkEntry.athlete.displayName || gkEntry.athlete.shortName || `Portero ${teamName}`,
              headshot: gkEntry.athlete.headshot?.href || `https://a.espncdn.com/i/headshots/soccer/players/full/${aid}.png`,
              latestIdx: i + bIdx,
              entries: [],
            });
          }
          const rec = gkStatsById.get(aid);
          rec.latestIdx = Math.min(rec.latestIdx, i + bIdx);
          rec.entries.push({ idx: i + bIdx, val: sv, evId: String(ev.id) });
        })
      );
    }

    // Pick the active starter GK (played in most recent 2 games and highest appearances)
    const gks = Array.from(gkStatsById.values()).sort((a, b) => {
      const aRec = a.latestIdx <= 1 ? 1 : 0;
      const bRec = b.latestIdx <= 1 ? 1 : 0;
      if (bRec !== aRec) return bRec - aRec;
      return b.entries.length - a.entries.length;
    });
    const bestGk = gks[0];
    if (!bestGk || !bestGk.entries.length) {
      soccerGkCache.set(cKey, { ts: Date.now(), data: null });
      return null;
    }

    bestGk.entries.sort((a, b) => a.idx - b.idx);
    const vals = bestGk.entries.map((e) => e.val);
    const eventIds20 = bestGk.entries.map((e) => e.evId);
    const n = vals.length;
    const avg = +(vals.reduce((s, v) => s + v, 0) / n).toFixed(2);
    const l5 = vals.slice(0, Math.min(5, n));
    const avg5 = +(l5.reduce((s, v) => s + v, 0) / l5.length).toFixed(2);
    const sorted = [...vals].sort((a, b) => a - b);
    const median = sorted[Math.floor(n / 2)];
    const variance = vals.reduce((s, v) => s + (v - avg) ** 2, 0) / Math.max(1, n);
    const stdDev = +Math.sqrt(variance).toFixed(2);
    const safeLine = avg >= 3.3 ? 2.5 : 1.5;

    const ser = {
      key: 'sv',
      label: 'Atajadas',
      cat: 'saves',
      n,
      vals,
      vals20: vals,
      eventIds20,
      avg,
      avg5,
      median,
      stdDev,
      min: Math.min(...vals),
      max: Math.max(...vals),
      safeLine,
      usageMult: 1,
    };
    const evalSafe = evaluateCustomPlayerLine(ser, safeLine, 1);
    const out = {
      id: bestGk.id,
      name: bestGk.name,
      pos: 'POR',
      headshot: bestGk.headshot,
      teamSide,
      teamName,
      roleHint: '🧤 Portero Titular (L8 Real)',
      gamesSampled: n,
      sourceTag: `Boxscore Real Portero (${n} PJ ESPN)`,
      usageMult: 1,
      props: [
        {
          ...ser,
          evalSafe,
          hotTrend: avg5 >= avg * 1.1 ? '🔥 En racha' : avg >= 3.5 ? '🧤 Alto Volumen' : '➡️ Estable',
        },
      ],
    };
    soccerGkCache.set(cKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    soccerGkCache.set(cKey, { ts: Date.now(), data: null });
    return null;
  }
}

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

async function fetchGamelogJson(url, timeoutMs = 8000) {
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
    if (d && d.ok === false && d.upstreamStatus) throw new Error('gamelog_unavailable');
    return d;
  }
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    throw new Error('gamelog_unavailable');
  }
}

function parseStatVal(raw, statKey) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  // Handle "made-attempted" like "2-5" (3PT, FG) or "22/31" (NFL C/ATT) -> extract made/completed
  if (/^\d+\s*[-/]\s*\d+$/.test(s) && /three|3pt|fg|ft|comp/i.test(statKey)) {
    return parseFloat(s.split(/[-/]/)[0]);
  }
  const n = parseFloat(s.replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function getTargetMetricsForSport(sport) {
  if (sport === 'nba') {
    return [
      { key: 'pts', label: 'Puntos', cat: 'pts', names: ['points', 'pts'], labels: ['PTS'] },
      { key: 'reb', label: 'Rebotes', cat: 'reb', names: ['totalrebounds', 'rebounds', 'reb'], labels: ['REB'] },
      { key: 'ast', label: 'Asistencias', cat: 'ast', names: ['assists', 'ast'], labels: ['AST'] },
      { key: '3pm', label: '3PT Metidos', cat: '3pm', names: ['threepointfieldgoalsmade-threepointfieldgoalsattempted', 'threepointfieldgoalsmade'], labels: ['3PT', '3PM'] },
      { key: 'blk', label: 'Bloqueos', cat: 'blk', names: ['blocks', 'blk'], labels: ['BLK'] },
      { key: 'stl', label: 'Robos', cat: 'stl', names: ['steals', 'stl'], labels: ['STL'] },
    ];
  }
  if (sport === 'ncaab' || sport === 'ncaaw') {
    return [
      { key: 'pts', label: 'Puntos', cat: 'pts', names: ['points', 'pts'], labels: ['PTS'] },
      { key: 'reb', label: 'Rebotes', cat: 'reb', names: ['totalrebounds', 'rebounds', 'reb'], labels: ['REB'] },
      { key: 'ast', label: 'Asistencias', cat: 'ast', names: ['assists', 'ast'], labels: ['AST'] },
      { key: '3pm', label: 'Triples (3PM)', cat: '3pm', names: ['threepointfieldgoalsmade-threepointfieldgoalsattempted', 'threepointfieldgoalsmade'], labels: ['3PT', '3PM'] },
    ];
  }
  if (sport === 'nhl') {
    return [
      { key: 'sog', label: 'Tiros a Gol', cat: 'sog', names: ['shots', 'shotstotal', 'sog'], labels: ['SOG', 'S'] },
      { key: 'pts', label: 'Puntos (G+A)', cat: 'pts', names: ['points', 'pts'], labels: ['PTS', 'P'] },
      { key: 'goals', label: 'Goles', cat: 'goals', names: ['goals'], labels: ['G'] },
    ];
  }
  if (sport === 'nfl' || sport === 'ncaaf') {
    return [
      { key: 'pass_yds', label: 'Yds de Pase', cat: 'passing', names: ['passingyards'], labels: ['PASS YDS', 'YDS'] },
      { key: 'pass_td', label: 'Pases de TD', cat: 'passing', names: ['passingtouchdowns'], labels: ['PASS TD', 'TD'] },
      { key: 'pass_comp', label: 'Pases Completos', cat: 'passing', names: ['completions', 'completions-attempts'], labels: ['CMP', 'C/ATT'] },
      { key: 'rush_yds', label: 'Yds de Carrera', cat: 'rushing', names: ['rushingyards'], labels: ['RUSH YDS'] },
      { key: 'rush_att', label: 'Acarreos', cat: 'rushing', names: ['rushingattempts', 'carries'], labels: ['CAR', 'ATT'] },
      { key: 'rush_td', label: 'TDs Tierra', cat: 'tds', names: ['rushingtouchdowns'], labels: ['RUSH TD'] },
      { key: 'rec_yds', label: 'Yds de Recepción', cat: 'receiving', names: ['receivingyards'], labels: ['REC YDS'] },
      { key: 'rec', label: 'Recepciones', cat: 'receiving', names: ['receptions'], labels: ['REC'] },
      { key: 'rec_td', label: 'TDs Recepción', cat: 'tds', names: ['receivingtouchdowns'], labels: ['REC TD'] },
      { key: 'fg_made', label: 'Field Goals (FG)', cat: 'fg', names: ['fieldgoalsmade', 'fieldgoalsmade-fieldgoalsattempted'], labels: ['FG', 'FGM'] },
    ];
  }
  if (sport === 'soccer') {
    return [
      { key: 'g', label: 'Anota Gol', cat: 'scorers', names: ['totalgoals', 'goals'], labels: ['G'] },
      { key: 'sh', label: 'Tiros Totales', cat: 'shots', names: ['totalshots', 'shots'], labels: ['SH'] },
      { key: 'st', label: 'Tiros al Arco', cat: 'sot', names: ['shotsontarget'], labels: ['ST', 'SOG'] },
      { key: 'sv', label: 'Atajadas', cat: 'saves', names: ['saves'], labels: ['SV'] },
    ];
  }
  return [];
}

async function fetchAthleteLast10(leaguePath, athleteId, sport) {
  if (!leaguePath || !athleteId) return null;
  const effectivePath = sport === 'soccer' ? 'soccer/all' : leaguePath;
  const cacheKey = `${effectivePath}:${athleteId}`;
  const cached = gamelogCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;

  try {
    const url = `${ESPN_WEB_COMMON}/${effectivePath}/athletes/${athleteId}/gamelog`;
    const data = await fetchGamelogJson(url);
    const names = (data.names || []).map((x) => String(x).toLowerCase());
    const labels = (data.labels || []).map((x) => String(x).toUpperCase());

    const eventsMeta = data.events || {};
    const rows = [];
    for (const st of data.seasonTypes || []) {
      for (const cat of st.categories || []) {
        for (const ev of cat.events || []) {
          if (Array.isArray(ev.stats) && ev.stats.length) {
            const meta = eventsMeta[String(ev.eventId)] || {};
            const atVs = String(meta.atVs || '').trim();
            const isHomeGame = atVs === 'vs' ? true : atVs === '@' ? false : null;
            rows.push({ eventId: ev.eventId, stats: ev.stats, isHomeGame });
          }
        }
      }
    }

    // V21 Outlier Engine: pulls up to 20 real official games (L5 / L10 / L20 + Home/Away splits!)
    const last20Rows = rows.slice(0, 20);
    if (last20Rows.length < 3) return null;

    const targets = getTargetMetricsForSport(sport);
    const series = [];

    for (const t of targets) {
      let colIdx = -1;
      for (const nm of t.names) {
        const i = names.findIndex((x) => x === nm);
        if (i >= 0) { colIdx = i; break; }
      }
      if (colIdx < 0) {
        for (const lb of t.labels) {
          const i = labels.findIndex((x) => x === lb);
          if (i >= 0) { colIdx = i; break; }
        }
      }
      if (colIdx < 0) continue;

      const paired = last20Rows
        .map((r) => ({ v: parseStatVal(r.stats[colIdx], t.key), h: r.isHomeGame, eid: String(r.eventId || '') }))
        .filter((p) => p.v !== null);
      if (paired.length < 3) continue;

      const vals20 = paired.map((p) => p.v);
      const homeFlags20 = paired.map((p) => p.h);
      const eventIds20 = paired.map((p) => p.eid);
      const vals = vals20.slice(0, Math.min(10, vals20.length));

      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const avg20 = vals20.reduce((a, b) => a + b, 0) / vals20.length;
      const minAllow = ['blk', 'stl', 'g', 'rush_td', 'rec_td', 'pass_td', 'fg_made'].includes(t.key) ? 0.15 : 0.45;
      if (avg < minAllow) continue; // Skip irrelevant stats

      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const variance = vals.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / vals.length;
      const stdDev = Math.max(0.55, Math.sqrt(variance));
      const last5 = vals.slice(0, Math.min(5, vals.length));
      const avg5 = last5.reduce((a, b) => a + b, 0) / last5.length;

      series.push({
        key: t.key,
        label: t.label,
        cat: t.cat || t.key,
        n: vals.length,
        n20: vals20.length,
        vals,
        vals20,
        homeFlags20,
        eventIds20,
        avg: +avg.toFixed(1),
        avg5: +avg5.toFixed(1),
        avg20: +avg20.toFixed(1),
        median: +median.toFixed(1),
        stdDev: +stdDev.toFixed(2),
        min: sorted[0],
        max: sorted[sorted.length - 1],
      });
    }

    // V18/V21/V23: Game-by-game derived Combos & Specials (up to L20 with real event IDs!)
    const byKey = new Map(series.map((s) => [s.key, s]));
    const baseHomeFlags = series[0]?.homeFlags20 || [];
    const baseEventIds = series[0]?.eventIds20 || [];
    const makeDerived = (key, label, cat, vals20) => {
      if (!vals20 || vals20.length < 3) return;
      const vals = vals20.slice(0, Math.min(10, vals20.length));
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const avg20 = vals20.reduce((a, b) => a + b, 0) / vals20.length;
      if (avg < 0.2) return;
      const sorted = [...vals].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const variance = vals.reduce((s, v) => s + Math.pow(v - avg, 2), 0) / vals.length;
      const stdDev = Math.max(0.75, Math.sqrt(variance));
      const last5 = vals.slice(0, Math.min(5, vals.length));
      const avg5 = last5.reduce((a, b) => a + b, 0) / last5.length;
      series.push({
        key, label, cat, n: vals.length, n20: vals20.length, vals, vals20,
        homeFlags20: baseHomeFlags.slice(0, vals20.length),
        eventIds20: baseEventIds.slice(0, vals20.length),
        avg: +avg.toFixed(1), avg5: +avg5.toFixed(1), avg20: +avg20.toFixed(1), median: +median.toFixed(1),
        stdDev: +stdDev.toFixed(2), min: sorted[0], max: sorted[sorted.length - 1],
      });
    };

    if (sport === 'nba') {
      const sP = byKey.get('pts')?.vals20;
      const sR = byKey.get('reb')?.vals20;
      const sA = byKey.get('ast')?.vals20;
      const sB = byKey.get('blk')?.vals20;
      const sS = byKey.get('stl')?.vals20;
      const nMin = Math.min(sP?.length || 0, sR?.length || 0, sA?.length || 0);
      if (nMin >= 3) {
        const pra = [], pr = [], pa = [], ra = [];
        let ddHits = 0, tdHits = 0;
        for (let i = 0; i < nMin; i++) {
          const vp = sP[i] || 0, vr = sR[i] || 0, va = sA[i] || 0;
          const vb = sB?.[i] || 0, vs = sS?.[i] || 0;
          pra.push(vp + vr + va);
          pr.push(vp + vr);
          pa.push(vp + va);
          ra.push(vr + va);
          if (i < 10) {
            const doubleDigits = [vp, vr, va, vb, vs].filter((x) => x >= 10).length;
            if (doubleDigits >= 2) ddHits++;
            if (doubleDigits >= 3) tdHits++;
          }
        }
        makeDerived('pra', 'Puntos + Rebotes + Asistencias', 'combos', pra);
        makeDerived('pr', 'Puntos + Rebotes', 'combos', pr);
        makeDerived('pa', 'Puntos + Asistencias', 'combos', pa);
        makeDerived('ra', 'Rebotes + Asistencias', 'combos', ra);
        const n10 = Math.min(10, nMin);
        const ddProbYes = +(((ddHits + 0.6) / (n10 + 2.4)) * 100).toFixed(1);
        const tdProbYes = +(((tdHits + 0.25) / (n10 + 3.0)) * 100).toFixed(1);
        series.push({
          key: 'dd', label: 'Doble-Doble', cat: 'specials', isBinary: true,
          n: n10, vals: [], hitYes: ddHits, avg: +(ddHits / n10).toFixed(2), avg5: 0, median: 0, stdDev: 1, min: 0, max: 1,
          yesPct: ddProbYes, noPct: +(100 - ddProbYes).toFixed(1),
        });
        series.push({
          key: 'td', label: 'Triple-Doble', cat: 'specials', isBinary: true,
          n: n10, vals: [], hitYes: tdHits, avg: +(tdHits / n10).toFixed(2), avg5: 0, median: 0, stdDev: 1, min: 0, max: 1,
          yesPct: tdProbYes, noPct: +(100 - tdProbYes).toFixed(1),
        });
      }
    } else if (sport === 'nfl') {
      const sRuTd = byKey.get('rush_td')?.vals20;
      const sReTd = byKey.get('rec_td')?.vals20;
      const nTd = Math.max(sRuTd?.length || 0, sReTd?.length || 0);
      if (nTd >= 3) {
        const totTd = [];
        for (let i = 0; i < nTd; i++) totTd.push((sRuTd?.[i] || 0) + (sReTd?.[i] || 0));
        makeDerived('tds_any', 'TDs Anotados', 'tds', totTd);
      }
    }

    const out = { gamesSampled: last20Rows.length, series };
    gamelogCache.set(cacheKey, { ts: Date.now(), data: out });
    return out;
  } catch {
    return null;
  }
}

export function evaluateCustomPlayerLine(statSeries, lineVal, usageMult = 1.0) {
  const line = Number(lineVal);
  if (!statSeries || !Number.isFinite(line) || line < 0) return null;

  const adjMean = +(statSeries.avg * usageMult).toFixed(1);
  const hitCount = statSeries.vals.filter((v) => v > line).length;
  const hitRatePct = +((hitCount / statSeries.n) * 100).toFixed(0);
  // V12 Math Upgrade: Use Exact Negative Binomial for low-count discrete stats (3PM, goals, SOG, shots), Gaussian for high-count totals
  const isLowCount = ['3pm', 'goals', 'g', 'sog', 'st', 'sh'].includes(statSeries.key) || adjMean < 6.5;
  const pOverModel = isLowCount
    ? negBinomOverProb(Math.max(0.3, adjMean), line, 0.08)
    : (1 - normalCDF((line - adjMean) / Math.max(0.85, statSeries.stdDev))) * 100;
  // Blend empirical 10-game hit rate (38%) + parametric distribution (62%)
  const overPct = +clampProb((pOverModel * 0.62 + hitRatePct * 0.38) / 100, 0.04, 0.96) * 100;
  const cleanOver = +overPct.toFixed(1);
  const cleanUnder = +(100 - cleanOver).toFixed(1);

  return {
    line,
    adjMean,
    hitCount,
    n: statSeries.n,
    hitRatePct,
    overPct: cleanOver,
    underPct: cleanUnder,
    dir: cleanOver >= cleanUnder ? 'over' : 'under',
    bestPct: Math.max(cleanOver, cleanUnder),
  };
}

function collectCandidateStars(match, summary, injuries) {
  const outNames = new Set(
    [...(injuries?.home || []), ...(injuries?.away || [])]
      .filter((i) => /out|injured|suspended|ir\b/i.test(i.status || ''))
      .map((i) => normalizeSearchText(i.name))
  );

  const stars = [];
  const seenIds = new Set();

  const pushStar = (ath, teamSide, teamName, roleHint = '') => {
    const id = String(ath?.id || '');
    const name = ath?.displayName || ath?.shortName || '';
    if (!id || !name || seenIds.has(id)) return;
    if (outNames.has(normalizeSearchText(name))) return; // Never recommend props for an OUT player!
    seenIds.add(id);
    stars.push({
      id,
      name,
      pos: ath.position?.abbreviation || '',
      headshot: ath.headshot?.href || '',
      teamSide,
      teamName,
      roleHint,
    });
  };

  // Source 1: summary.leaders (best stars of both teams!)
  for (const lb of summary?.leaders || []) {
    const tid = String(lb.team?.id || '');
    const side = tid === String(match.home.id) ? 'home' : 'away';
    const tName = side === 'home' ? match.home.name : match.away.name;
    for (const cat of (lb.leaders || []).slice(0, 3)) {
      const top = cat.leaders?.[0];
      if (top?.athlete) pushStar(top.athlete, side, tName, `${cat.shortDisplayName || cat.name}: ${top.displayValue || ''}`);
    }
  }

  // Source 2: summary.boxscore.players (live or recent stars — scan ALL stat groups for NFL QB/RB/WR/TE/K!)
  const maxGroups = match.sport === 'nfl' ? 5 : 2;
  const maxPerGrp = match.sport === 'nfl' ? 3 : 4;
  for (const bp of summary?.boxscore?.players || []) {
    const tid = String(bp.team?.id || '');
    const side = tid === String(match.home.id) ? 'home' : 'away';
    const tName = side === 'home' ? match.home.name : match.away.name;
    for (const st of (bp.statistics || []).slice(0, maxGroups)) {
      for (const a of (st.athletes || []).slice(0, maxPerGrp)) {
        if (a.athlete) pushStar(a.athlete, side, tName, a.athlete.position?.abbreviation || st.name || '');
      }
    }
  }

  // Source 3 (Soccer rosters): grab starting GK + top forwards/midfielders with official ESPN headshots!
  if (match.sport === 'soccer' && Array.isArray(summary?.rosters)) {
    for (const ros of summary.rosters) {
      const tid = String(ros.team?.id || '');
      const side = tid === String(match.home.id) ? 'home' : 'away';
      const tName = side === 'home' ? match.home.name : match.away.name;
      const starters = (ros.roster || []).filter((r) => r.starter);
      const gk = starters.find((r) => /^g$/i.test(r.position?.abbreviation || ''));
      if (gk?.athlete) {
        const aid = gk.athlete.id;
        pushStar(
          { ...gk.athlete, headshot: gk.athlete.headshot || (aid ? { href: `https://a.espncdn.com/i/headshots/soccer/players/full/${aid}.png` } : null) },
          side,
          tName,
          'POR'
        );
      }
      const attackers = starters
        .filter((r) => /^(f|fw|st|cf|lw|rw|m|am|cm|cdm|dm|lm|rm|d|cb|lb|rb)$/i.test(r.position?.abbreviation || ''))
        .slice(0, 5);
      for (const att of attackers) {
        if (att?.athlete) {
          const aid = att.athlete.id;
          pushStar(
            { ...att.athlete, headshot: att.athlete.headshot || (aid ? { href: `https://a.espncdn.com/i/headshots/soccer/players/full/${aid}.png` } : null) },
            side,
            tName,
            att.position?.abbreviation || 'TIT'
          );
        }
      }
    }
  }

  // Source 1b: match.home/away.topLeaders (catches active franchise stars like Curry not leading season totals due to missed games)
  for (const sideInfo of [
    { side: 'home', team: match.home },
    { side: 'away', team: match.away },
  ]) {
    for (const tl of sideInfo.team?.topLeaders || []) {
      if (tl?.id && tl?.name) {
        pushStar(
          { id: tl.id, displayName: tl.name, position: { abbreviation: tl.pos || '' }, headshot: tl.headshot ? { href: tl.headshot } : null },
          sideInfo.side,
          sideInfo.team.name,
          tl.stat || 'Líder'
        );
      }
    }
    // Also include DTD / Questionable / Probable stars (NOT Out!) so users can inspect their real L10 props
    const sideInjs = sideInfo.side === 'home' ? injuries?.home || [] : injuries?.away || [];
    for (const inj of sideInjs) {
      if (!inj?.id || !inj?.name) continue;
      if (/out|injured reserve|\bir\b|suspend|inactiv/i.test(inj.status || '')) continue;
      if (/day-to-day|questionable|probable|gtd/i.test(inj.status || '')) {
        pushStar(
          { id: inj.id, displayName: inj.name, position: { abbreviation: inj.pos || '' }, headshot: inj.headshot ? { href: inj.headshot } : null },
          sideInfo.side,
          sideInfo.team.name,
          `🩹 ${inj.status}`
        );
      }
    }
  }

  // Balance up to 5 home + 5 away (NBA/NFL/Soccer)
  const perSide = match.sport === 'nfl' || match.sport === 'nba' || match.sport === 'soccer' ? 5 : 4;
  const homeStars = stars.filter((s) => s.teamSide === 'home').slice(0, perSide);
  const awayStars = stars.filter((s) => s.teamSide === 'away').slice(0, perSide);
  return [...homeStars, ...awayStars];
}

export async function analyzeMatchPlayerProps(match, summary, injuries) {
  if (!match || match.sport === 'tennis' || match.sport === 'ufc' || match.leaguePath === 'soccer/all') {
    return { players: [], usageAlerts: [] };
  }

  const stars = collectCandidateStars(match, summary, injuries);
  if (!stars.length) return { players: [], usageAlerts: [] };

  const homeStarOutCnt = (match.analysis?.starInjuryAlert?.length && match.analysis?.favSide === 'home')
    ? match.analysis.starInjuryAlert.length
    : (injuries?.home || []).filter((i) => /out|injured/i.test(i.status)).length >= 3 ? 1 : 0;
  const awayStarOutCnt = (match.analysis?.starInjuryAlert?.length && match.analysis?.favSide === 'away')
    ? match.analysis.starInjuryAlert.length
    : (injuries?.away || []).filter((i) => /out|injured/i.test(i.status)).length >= 3 ? 1 : 0;

  const usageAlerts = [];
  if (homeStarOutCnt > 0) usageAlerts.push(`⚡ Usage Boost (${match.home.name}): bajas importantes redistribuyen +12% tiros/volumen a titulares sanos.`);
  if (awayStarOutCnt > 0) usageAlerts.push(`⚡ Usage Boost (${match.away.name}): bajas importantes redistribuyen +12% tiros/volumen a titulares sanos.`);

  const blowoutIntel = match.analysis?.blowoutIntel;
  const absSpread = blowoutIntel?.absSpread ?? (typeof match.odds?.spread === 'number' ? Math.abs(match.odds.spread) : 0);
  const blowoutRisk = blowoutIntel?.isHighRisk || (match.sport === 'nba' && absSpread >= 13.5) || ((match.sport === 'ncaab' || match.sport === 'ncaaw') && absSpread >= 18.5);
  const starterMinsMult = blowoutIntel?.starterMinsFactor ?? (blowoutRisk ? 0.93 : 1.0);
  if (blowoutRisk) {
    usageAlerts.push(
      `🪑 Alerta de Paliza (spread ${absSpread}${blowoutIntel ? ` · Prob. paliza ${blowoutIntel.blowoutProbPct}%` : ''}): minutos proyectados de titulares ajustados a ${Math.round(starterMinsMult * 100)}% por descanso en 4to cuarto.`
    );
  }

  const players = [];
  await Promise.allSettled(
    stars.map(async (st) => {
      const gl = await fetchAthleteLast10(match.leaguePath, st.id, match.sport);
      if (!gl || !gl.series.length) return;

      const isB2B = st.teamSide === 'home' ? match.home.isB2B : match.away.isB2B;
      const hasUsageBoost = st.teamSide === 'home' ? homeStarOutCnt > 0 : awayStarOutCnt > 0;
      const usageMult = (hasUsageBoost ? 1.11 : 1.0) * (isB2B ? 0.95 : 1.0) * starterMinsMult;

      const props = gl.series.map((ser) => {
        if (ser.isBinary) {
          return {
            ...ser,
            safeLine: 1,
            evalSafe: {
              line: 1,
              adjMean: ser.avg,
              hitCount: ser.hitYes,
              n: ser.n,
              hitRatePct: Math.round((ser.hitYes / Math.max(1, ser.n)) * 100),
              overPct: ser.yesPct,
              underPct: ser.noPct,
              dir: ser.yesPct >= ser.noPct ? 'over' : 'under',
              bestPct: Math.max(ser.yesPct, ser.noPct),
            },
            hotTrend: ser.yesPct >= 50 ? '🔥 Frecuente' : '🛡️ Difícil',
            usageMult: +usageMult.toFixed(3),
          };
        }
        // Compute a smart Draftea-style conservative safe line (~80% of median floored to .5)
        const safeLine = Math.max(0.5, Math.floor(Math.min(ser.median, ser.avg) * 0.82) + 0.5);
        const evalSafe = evaluateCustomPlayerLine(ser, safeLine, usageMult);
        const hotTrend = ser.avg5 >= ser.avg * 1.10 ? '🔥 En racha' : ser.avg5 <= ser.avg * 0.88 ? '❄️ Frío' : '➡️ Estable';
        return {
          ...ser,
          safeLine,
          evalSafe,
          hotTrend,
          usageMult: +usageMult.toFixed(3),
        };
      });

      players.push({
        ...st,
        gamesSampled: gl.gamesSampled,
        isB2B,
        hasUsageBoost,
        usageMult: +usageMult.toFixed(3),
        props,
      });
    })
  );

  // V18 Soccer Goalkeepers & Scorers Fallback from Official ESPN Lineups/Leaders (when ESPN doesn't expose soccer gamelog JSON)
  if (match.sport === 'soccer') {
    const existingIds = new Set(players.map((p) => p.id));
    const poisson = match.analysis?.poisson;
    const sotRow = (match.analysis?.statMarkets || []).find((r) => r.key === 'sot');
    const mSot = String(sotRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/);
    const totalExpSot = mSot ? parseFloat(mSot[1]) : 8.5;

    for (const st of stars) {
      if (existingIds.has(st.id)) continue;
      const isGk = /^por$|^gk$|^g$/i.test(st.pos || st.roleHint || '');
      const teamLam = st.teamSide === 'home' ? (poisson?.lambdaHome || 1.35) : (poisson?.lambdaAway || 1.05);
      const oppLam = st.teamSide === 'home' ? (poisson?.lambdaAway || 1.05) : (poisson?.lambdaHome || 1.35);

      if (isGk) {
        const oppSotShare = oppLam / Math.max(0.8, teamLam + oppLam);
        const expSaves = +(Math.max(1.4, totalExpSot * oppSotShare * 0.72)).toFixed(1);
        const line = expSaves >= 3.3 ? 2.5 : 1.5;
        const ovPct = negBinomOverProb(expSaves, line, 0.08);
        players.push({
          ...st,
          gamesSampled: 0,
          sourceTag: 'Proyección Portero Titular (xSOT Rival)',
          usageMult: 1,
          props: [
            {
              key: 'sv', label: 'Atajadas', cat: 'saves', n: 10, vals: [], avg: expSaves, avg5: expSaves, median: expSaves, stdDev: 1.3, min: 0, max: 8,
              safeLine: line,
              evalSafe: { line, adjMean: expSaves, hitCount: Math.round(ovPct / 10), n: 10, hitRatePct: Math.round(ovPct), overPct: ovPct, underPct: +(100 - ovPct).toFixed(1), dir: ovPct >= 50 ? 'over' : 'under', bestPct: Math.max(ovPct, +(100 - ovPct).toFixed(1)) },
              hotTrend: '🧤 Portero Titular',
              usageMult: 1,
            },
          ],
        });
      } else {
        // Forward / Midfielder / Defender from ESPN leaders or starting XI
        const isTopScorerHint = /goal|gol/i.test(st.roleHint || '');
        const isDef = /^(d|cb|lb|rb|wb|cdm|dm)$/i.test(st.pos || '');
        const isFwd = /^(f|fw|st|cf|lw|rw|del)$/i.test(st.pos || '');
        const share = isTopScorerHint ? 0.34 : isFwd ? 0.25 : isDef ? 0.05 : 0.13;
        const expG = +(teamLam * share).toFixed(2);
        const pGoal = +((1 - Math.exp(-expG)) * 100).toFixed(1);
        const expShots = +(Math.max(isDef ? 0.45 : 0.85, expG * 6.4)).toFixed(1);
        const expSot = +(Math.max(isDef ? 0.15 : 0.35, expG * 2.75)).toFixed(1);
        const pShot1 = negBinomOverProb(expShots, 0.5, 0.08);
        const pSot1 = negBinomOverProb(expSot, 0.5, 0.08);
        players.push({
          ...st,
          gamesSampled: 0,
          sourceTag: isTopScorerHint ? 'Líder Goleador ESPN' : 'Titular Oficial ESPN',
          usageMult: 1,
          props: [
            {
              key: 'g', label: 'Anota Gol', cat: 'scorers', isBinary: true, n: 10, vals: [], hitYes: Math.round(pGoal / 10), avg: expG, avg5: expG, median: 0, stdDev: 0.6, min: 0, max: 3,
              yesPct: pGoal, noPct: +(100 - pGoal).toFixed(1), safeLine: 1,
              evalSafe: { line: 1, adjMean: expG, hitCount: Math.round(pGoal / 10), n: 10, hitRatePct: Math.round(pGoal), overPct: pGoal, underPct: +(100 - pGoal).toFixed(1), dir: pGoal >= 50 ? 'over' : 'under', bestPct: Math.max(pGoal, +(100 - pGoal).toFixed(1)) },
              hotTrend: isTopScorerHint ? '⚽ Goleador' : '🎯 Ofensivo',
              usageMult: 1,
            },
            {
              key: 'sh', label: 'Tiros Totales', cat: 'shots', plusOnly: true, n: 10, vals: [], avg: expShots, avg5: expShots, median: expShots, stdDev: 1.1, min: 0, max: 6,
              safeLine: 1.0,
              evalSafe: { line: 0.5, adjMean: expShots, hitCount: Math.round(pShot1 / 10), n: 10, hitRatePct: Math.round(pShot1), overPct: pShot1, underPct: +(100 - pShot1).toFixed(1), dir: 'over', bestPct: pShot1 },
              hotTrend: '🎯 1.0+ / 2.0+',
              usageMult: 1,
            },
            {
              key: 'st', label: 'Tiros al Arco', cat: 'sot', plusOnly: true, n: 10, vals: [], avg: expSot, avg5: expSot, median: expSot, stdDev: 0.8, min: 0, max: 4,
              safeLine: 1.0,
              evalSafe: { line: 0.5, adjMean: expSot, hitCount: Math.round(pSot1 / 10), n: 10, hitRatePct: Math.round(pSot1), overPct: pSot1, underPct: +(100 - pSot1).toFixed(1), dir: 'over', bestPct: pSot1 },
              hotTrend: '🥅 Al Arco',
              usageMult: 1,
            },
          ],
        });
      }
    }
  }

  // V35 Soccer Real Goalkeepers L8 Boxscore Fetch (ensures "🧤 Atajadas Portero" ALWAYS appears even pre-game before XI drop!)
  if (match.sport === 'soccer') {
    const hasHomeGk = players.some((p) => p.teamSide === 'home' && p.props?.some((pr) => pr.cat === 'saves'));
    const hasAwayGk = players.some((p) => p.teamSide === 'away' && p.props?.some((pr) => pr.cat === 'saves'));
    const gkJobs = [];
    if (!hasHomeGk && match.home?.id) {
      gkJobs.push(fetchSoccerTeamGoalkeeperL10(match.leaguePath, match.home.id, match.home.name, 'home'));
    }
    if (!hasAwayGk && match.away?.id) {
      gkJobs.push(fetchSoccerTeamGoalkeeperL10(match.leaguePath, match.away.id, match.away.name, 'away'));
    }
    if (gkJobs.length) {
      const gkRes = await Promise.allSettled(gkJobs);
      for (const r of gkRes) {
        if (r.status === 'fulfilled' && r.value && !players.some((p) => String(p.id) === String(r.value.id))) {
          players.push(r.value);
        }
      }
    }

    // Fallback projection if schedule lacked boxscores for either side's GK
    const poisson = match.analysis?.poisson;
    const sotRow = (match.analysis?.statMarkets || []).find((r) => r.key === 'sot');
    const mSot = String(sotRow?.projection || '').match(/~\s*(\d+(?:\.\d+)?)/);
    const totalExpSot = mSot ? parseFloat(mSot[1]) : 8.5;
    for (const side of ['home', 'away']) {
      if (players.some((p) => p.teamSide === side && p.props?.some((pr) => pr.cat === 'saves'))) continue;
      const tObj = side === 'home' ? match.home : match.away;
      const teamLam = side === 'home' ? (poisson?.lambdaHome || 1.35) : (poisson?.lambdaAway || 1.05);
      const oppLam = side === 'home' ? (poisson?.lambdaAway || 1.05) : (poisson?.lambdaHome || 1.35);
      const oppSotShare = oppLam / Math.max(0.8, teamLam + oppLam);
      const expSaves = +(Math.max(1.5, totalExpSot * oppSotShare * 0.72)).toFixed(1);
      const line = expSaves >= 3.3 ? 2.5 : 1.5;
      const ovPct = negBinomOverProb(expSaves, line, 0.08);
      players.push({
        id: `gk_proj_${side}_${tObj.id || side}`,
        name: `Portero Titular (${tObj.name})`,
        pos: 'POR',
        headshot: tObj.logo || '',
        teamSide: side,
        teamName: tObj.name,
        roleHint: '🧤 Portero Proyectado',
        gamesSampled: 0,
        sourceTag: 'Proyección Portero Titular (xSOT Rival)',
        usageMult: 1,
        props: [
          {
            key: 'sv', label: 'Atajadas', cat: 'saves', n: 10, vals: [], avg: expSaves, avg5: expSaves, median: expSaves, stdDev: 1.3, min: 0, max: 8,
            safeLine: line,
            evalSafe: { line, adjMean: expSaves, hitCount: Math.round(ovPct / 10), n: 10, hitRatePct: Math.round(ovPct), overPct: ovPct, underPct: +(100 - ovPct).toFixed(1), dir: ovPct >= 50 ? 'over' : 'under', bestPct: Math.max(ovPct, +(100 - ovPct).toFixed(1)) },
            hotTrend: '🧤 Portero Titular',
            usageMult: 1,
          },
        ],
      });
    }
  }

  // Sort by highest safe-line probability first!
  players.sort((a, b) => (b.props[0]?.evalSafe?.overPct || 0) - (a.props[0]?.evalSafe?.overPct || 0));
  return { players, usageAlerts };
}

// =========================================================================
// V16: LISTA PLANA DE PICKS POR JUGADOR ("Pepito ↑ 1.5 Rebotes") — lo que SÍ se apuesta en Draftea
// Para cada estadística elige la línea MÁS ALTA que todavía cumple >= minProb Y >= 80% de aciertos reales en sus
// últimos 10 partidos (Más de), o la línea MÁS BAJA segura (Menos de). Nunca inventa: usa gamelogs oficiales ESPN.
// =========================================================================
export function buildPlayerPickList(players, sport, { minProb = 72, maxPerPlayer = 2, max = 14 } = {}) {
  const picks = [];
  for (const pl of players || []) {
    const own = [];
    for (const ser of pl.props || []) {
      if (!ser?.vals?.length || ser.n < 5) continue;
      const usage = ser.usageMult || 1;
      let bestOver = null;
      let bestUnder = null;
      // V29 Realistic Market Floor: eliminate trivial 0.5-rebound / 0.5-assist padding lines!
      const minRealisticLine =
        ser.key === 'pts'
          ? 5.5
          : ser.key === 'reb'
          ? 2.5
          : ser.key === 'ast'
          ? 1.5
          : ser.key === 'sog'
          ? 1.5
          : ser.key === '3pm'
          ? ser.avg >= 1.3
            ? 0.5
            : 1.5
          : 0.5;
      const top = Math.ceil(ser.max) + 0.5;
      for (let L = minRealisticLine; L <= top; L += 1) {
        const ev = evaluateCustomPlayerLine(ser, L, usage);
        if (!ev) continue;
        const underHits = ser.vals.filter((v) => v < L).length;
        if (ev.overPct >= minProb && ev.hitCount / ev.n >= 0.8) bestOver = { L, ev, hits: ev.hitCount };
        if (!bestUnder && ev.underPct >= minProb && underHits / ev.n >= 0.8 && L >= ser.avg + 0.5) {
          bestUnder = { L, ev, hits: underHits };
        }
      }
      const mk = (cand, dir) => {
        const probPct = dir === 'over' ? cand.ev.overPct : cand.ev.underPct;
        own.push({
          uid: `pp::${pl.id}:${ser.key}:${dir}:${cand.L}`,
          playerId: String(pl.id),
          name: pl.name,
          pos: pl.pos || '',
          headshot: pl.headshot || '',
          teamSide: pl.teamSide,
          teamName: pl.teamName,
          statKey: ser.key,
          statLabel: ser.label,
          line: cand.L,
          dir,
          probPct: +probPct.toFixed(1),
          hitCount: cand.hits,
          n: ser.n,
          avg: ser.avg,
          avg5: ser.avg5,
          hotTrend: ser.hotTrend || '',
          text: `${pl.name} ${dir === 'over' ? 'Más de' : 'Menos de'} ${cand.L} ${ser.label}`,
          short: `${pl.name} ${dir === 'over' ? '↑' : '↓'} ${cand.L} ${ser.label}`,
        });
      };
      if (bestOver) mk(bestOver, 'over');
      if (bestUnder) mk(bestUnder, 'under');
    }
    own.sort((a, b) => b.probPct - a.probPct);
    picks.push(...own.slice(0, maxPerPlayer));
  }
  picks.sort((a, b) => b.probPct - a.probPct || b.hitCount - a.hitCount);
  return picks.slice(0, max);
}

// =========================================================================
// V21 OUTLIER ENGINE: DEFENSA VS POSICIÓN (DvP), HIT RATES L5/L10/L20,
// BOX SCORE PROYECTADO Y REDISTRIBUCIÓN DE USO (USAGE BUMP EN WHAT-IF)
// =========================================================================
export function computeOpponentDvP(match, playerTeamSide, pos = '', statKey = 'pts') {
  const sport = match?.sport || '';
  const opp = playerTeamSide === 'home' ? match?.away : match?.home;
  const oppStats = opp?.teamStats || {};
  const oppName = opp?.name || 'Rival';
  const posClean = String(pos || '').toUpperCase().trim() || 'POS';

  // Compute defensive openness ratio from real team points/goals allowed & total pace
  let ratio = 1.0;
  if (sport === 'nba') {
    const oppAllowed = Number(oppStats.pointsAllowed || oppStats.avgPointsAgainst || match?.analysis?.smartTotal?.projected / 2 || 113.5);
    const leagueAvg = 113.5;
    ratio = Math.max(0.88, Math.min(1.14, oppAllowed / leagueAvg));
    // Position-specific defensive leverage (e.g. Centers on reb/blk, Guards on ast/3pm)
    if (/^C$|^PF/.test(posClean) && ['reb', 'blk', 'pr', 'ra'].includes(statKey)) ratio = 1 + (ratio - 1) * 1.35;
    if (/^PG|^SG|^G$/.test(posClean) && ['ast', '3pm', 'pa', 'pts'].includes(statKey)) ratio = 1 + (ratio - 1) * 1.25;
  } else if (sport === 'nfl') {
    const oppAllowed = Number(oppStats.pointsAllowed || match?.analysis?.smartTotal?.projected / 2 || 22.2);
    ratio = Math.max(0.86, Math.min(1.16, oppAllowed / 22.2));
  } else if (sport === 'soccer') {
    const teamLam = playerTeamSide === 'home' ? (match?.analysis?.poisson?.lambdaHome || 1.35) : (match?.analysis?.poisson?.lambdaAway || 1.15);
    ratio = Math.max(0.82, Math.min(1.22, teamLam / 1.32));
  }

  const pctDelta = +((ratio - 1) * 100).toFixed(1);
  const tone = pctDelta >= 4.0 ? 'good' : pctDelta <= -4.0 ? 'hard' : 'neutral';
  const badge =
    tone === 'good'
      ? `🛡️ DvP ${oppName} vs ${posClean}: +${pctDelta}% (Defensa blanda)`
      : tone === 'hard'
      ? `🛡️ DvP ${oppName} vs ${posClean}: ${pctDelta}% (Defensa dura)`
      : `🛡️ DvP ${oppName} vs ${posClean}: ${pctDelta >= 0 ? '+' : ''}${pctDelta}% (Media liga)`;

  return { mult: +ratio.toFixed(3), pctDelta, tone, badge };
}

export function computePlayerHitRates(pr, line, isHomeToday, dir = 'over') {
  const arr = pr?.vals20?.length ? pr.vals20 : pr?.vals || [];
  const flags = pr?.homeFlags20 || [];
  if (!arr.length || !Number.isFinite(Number(line))) return null;

  const check = (v) => (dir === 'under' ? v < line : v > line);
  const calc = (slice) => {
    if (!slice.length) return null;
    const hits = slice.filter(check).length;
    return { hits, n: slice.length, pct: Math.round((hits / slice.length) * 100) };
  };

  const l5 = calc(arr.slice(0, 5));
  const l10 = calc(arr.slice(0, 10));
  const l20 = calc(arr.slice(0, 20));

  const splitVals = [];
  for (let i = 0; i < arr.length; i++) {
    if (flags[i] === isHomeToday) splitVals.push(arr[i]);
  }
  const splitCalc = splitVals.length >= 2 ? calc(splitVals) : null;
  const split = splitCalc ? { ...splitCalc, label: isHomeToday ? 'Local' : 'Visita' } : null;

  // Game-by-game last 10 bars (oldest -> newest left-to-right like Outlier!)
  const gameBars = arr
    .slice(0, 10)
    .reverse()
    .map((v) => ({ val: v, hit: check(v) }));

  // Inflated-average trap detector: avg beats line, but actual L10 hit rate <= 50%!
  const avgTrapWarning =
    dir === 'over' && pr.avg > line && l10 && l10.pct <= 50
      ? `⚠️ Trampa de Promedio: promedia ${pr.avg}, pero solo cumplió ${l10.hits}/${l10.n} (${l10.pct}%)`
      : null;

  return { l5, l10, l20, split, gameBars, avgTrapWarning };
}

export function computeProjectedBoxScore(pl, match, usageBumpMult = 1.0) {
  const byK = new Map((pl.props || []).map((p) => [p.key, p]));
  const proj = (key) => {
    const pr = byK.get(key);
    if (!pr) return null;
    const dvp = computeOpponentDvP(match, pl.teamSide, pl.pos, key);
    const base = (pr.avg * 0.65 + (pr.avg5 || pr.avg) * 0.35) * (pr.usageMult || 1) * dvp.mult * usageBumpMult;
    return +base.toFixed(1);
  };
  if (match?.sport === 'nba') {
    const pts = proj('pts'), reb = proj('reb'), ast = proj('ast'), t3 = proj('3pm');
    const parts = [];
    if (pts !== null) parts.push(`${pts} Pts`);
    if (reb !== null) parts.push(`${reb} Reb`);
    if (ast !== null) parts.push(`${ast} Ast`);
    if (t3 !== null) parts.push(`${t3} 3PM`);
    if (pts !== null && reb !== null && ast !== null) parts.push(`${+(pts + reb + ast).toFixed(1)} PRA`);
    return parts.length ? parts.join(' · ') : '';
  }
  if (match?.sport === 'nfl') {
    const py = proj('pass_yds'), ry = proj('rush_yds'), recy = proj('rec_yds'), rec = proj('rec');
    const parts = [];
    if (py !== null) parts.push(`${py} Pass Yds`);
    if (ry !== null) parts.push(`${ry} Rush Yds`);
    if (recy !== null) parts.push(`${recy} Rec Yds`);
    if (rec !== null) parts.push(`${rec} Rec`);
    return parts.length ? parts.join(' · ') : '';
  }
  if (match?.sport === 'soccer') {
    const sh = proj('sh'), st = proj('st'), sv = proj('sv');
    const parts = [];
    if (sh !== null) parts.push(`${sh} Tiros`);
    if (st !== null) parts.push(`${st} Al Arco`);
    if (sv !== null) parts.push(`${sv} Atajadas`);
    return parts.length ? parts.join(' · ') : '';
  }
  return '';
}

// =========================================================================
// V38: MOTOR DE "JUGADORES MENOS SEGUROS" (BAJO VOLUMEN REAL — UNDERS)
// Detecta jugadores titulares/activos que NO producen una estadística concreta
// (ej. Menos de 1.5 Tiros al Arco, Menos de 1.5 Triples, Menos de 4.5 Rebotes,
// Menos de 3.5 Asistencias, Menos de 15.5 Puntos) con respaldo real L10/L20.
// =========================================================================
export function computeSafePlayerUnderForStat(pl, pr, match, totalMult = 1.0) {
  if (!pl || !pr || pr.isBinary) return null;
  if (pr.key === 'dd' || pr.key === 'td' || pr.key === 'g' || pr.key === 'tds_any') return null;

  const hasVals = Array.isArray(pr.vals) && pr.vals.length > 0;
  if (hasVals && pr.n < 5) return null; // Never pad with 1-4 game benchwarmers!

  const adjAvg = Math.max(0.05, Number(pr.avg || 0) * totalMult);
  // Build realistic sportsbook Under line candidates above adjAvg (tightest first!)
  let candidates = [];
  if (['pass_yds', 'rush_yds', 'rec_yds'].includes(pr.key)) {
    const base = Math.ceil((adjAvg + 12) / 5) * 5 - 0.5;
    candidates = [base, base + 10, base + 20, base + 30];
  } else if (['pts', 'pra', 'pr', 'pa'].includes(pr.key)) {
    const start = Math.max(4.5, Math.ceil(adjAvg + 2.5) - 0.5);
    candidates = [start, start + 2, start + 4, start + 6];
  } else if (['reb', 'ast', 'ra', 'rec', 'sh', 'sv'].includes(pr.key)) {
    const start = Math.max(1.5, Math.ceil(adjAvg + 0.6) - 0.5);
    candidates = [start, start + 1, start + 2, start + 3];
  } else {
    // 3pm, st (Tiros al Arco), sog, blk, stl
    const start = Math.max(1.5, Math.ceil(adjAvg + 0.4) - 0.5);
    candidates = [start, start + 1, start + 2];
  }

  for (const L of candidates) {
    let underPct = 0;
    let underHits = 0;
    let n = pr.n || 10;
    if (hasVals) {
      const ev = evaluateCustomPlayerLine(pr, L, totalMult);
      if (!ev) continue;
      underPct = ev.underPct;
      underHits = pr.vals.filter((v) => v < L).length;
      const empPct = (underHits / Math.max(1, n)) * 100;
      if (empPct < 75) continue; // Must have actually stayed UNDER in >=75% of real games!
    } else {
      const ov = negBinomOverProb(Math.max(0.12, adjAvg), L, 0.08);
      underPct = +(100 - ov).toFixed(1);
      underHits = Math.min(10, Math.round((underPct / 100) * 10));
    }

    if (underPct >= 74 && underPct <= 96.5) {
      const isLowProducer = adjAvg <= L * 0.52;
      const fairOdds = +Math.max(1.04, (100 / Math.max(6, underPct)) * 0.94).toFixed(2);
      return {
        line: L,
        underPct: +underPct.toFixed(1),
        underHits,
        n,
        empPct: Math.round((underHits / Math.max(1, n)) * 100),
        adjAvg: +adjAvg.toFixed(1),
        isLowProducer,
        fairOdds,
        reason: isLowProducer
          ? `🧊 Bajo volumen real (prom. ${adjAvg.toFixed(1)} vs línea <${L})`
          : `🛡️ Techo sólido (prom. ${adjAvg.toFixed(1)} · ${underHits}/${n} bajo ${L})`,
      };
    }
  }
  return null;
}

export function extractSafePlayerUndersFromMatch(players, match) {
  if (!Array.isArray(players) || !players.length || !match) return [];
  const out = [];
  for (const pl of players) {
    const isHomeToday = pl.teamSide === 'home';
    for (const pr of pl.props || []) {
      const dvp = computeOpponentDvP(match, pl.teamSide, pl.pos, pr.key);
      const totalMult = +((pr.usageMult || 1) * dvp.mult).toFixed(3);
      const su = computeSafePlayerUnderForStat(pl, pr, match, totalMult);
      if (!su) continue;
      const hitRates = pr.vals?.length ? computePlayerHitRates(pr, su.line, isHomeToday, 'under') : null;
      const catKey = pr.cat || pr.key;
      out.push({
        uid: `${match.uid}::su::${pl.id}:${pr.key}:u:${su.line}`,
        matchUid: match.uid,
        sport: match.sport,
        emoji: match.emoji,
        leagueLabel: match.leagueLabel,
        matchLabel: `${match.home.name} vs ${match.away.name}`,
        dayBucket: match.dayBucket || '',
        dateISO: match.dateISO || '',
        timeLocal: match.timeLocal || '',
        playerId: String(pl.id),
        playerName: pl.name,
        pos: pl.pos || '',
        headshot: pl.headshot || '',
        teamName: pl.teamName,
        statKey: pr.key,
        catKey,
        statLabel: pr.label,
        dir: 'under',
        line: su.line,
        pickLabel: `${pl.name} · Menos de ${su.line} ${pr.label}`,
        btnTop: `↓ Menos ${su.line}`,
        estOdds: `~${su.fairOdds.toFixed(2)}x`,
        probPct: su.underPct,
        avg: su.adjAvg,
        isLowProducer: su.isLowProducer,
        reason: su.reason,
        hitTxt: hitRates?.l10
          ? `${hitRates.l10.hits}/${hitRates.l10.n} (${hitRates.l10.pct}%)`
          : pr.vals?.length
          ? `${su.underHits}/${su.n} (${su.empPct}%)`
          : `Proy. ${su.adjAvg}/pj`,
        l10: hitRates?.l10 || null,
        dvp,
        matchRef: match,
      });
    }
  }
  out.sort((a, b) => (b.isLowProducer ? 1 : 0) - (a.isLowProducer ? 1 : 0) || b.probPct - a.probPct);
  return out;
}

// =========================================================================
// V18/V21/V38: TARJETAS DE JUGADORES POR CATEGORÍA CON HIT RATES L5/L10/L20,
// DEFENSA VS POSICIÓN (DvP), BOX SCORE PROYECTADO, USAGE BUMP Y MENOS SEGUROS
// =========================================================================
export function buildDrafteaPlayerCategories(players, match, { whatIfOutPlayers = [] } = {}) {
  const sport = match?.sport || '';
  if (!['nba', 'nfl', 'soccer'].includes(sport)) {
    return {
      supported: false,
      categories: [],
      note:
        sport === 'tennis'
          ? 'En Tenis solo se ofrece mercado Money Line (sin props de jugador).'
          : `En ${sport.toUpperCase()} todos los mercados son por equipo/partido (usa las pestañas de arriba: Partido Completo, Mitades, Cuartos o Periodos).`,
    };
  }

  const outIdSet = new Set((whatIfOutPlayers || []).map((w) => String(w.id)));
  const outByTeam = { home: [], away: [] };
  for (const w of whatIfOutPlayers || []) {
    if (w.teamSide === 'home') outByTeam.home.push(w);
    else if (w.teamSide === 'away') outByTeam.away.push(w);
  }

  const CAT_DEFS =
    sport === 'nba'
      ? [
          { key: 'pts', icon: '🏀', label: 'Puntos (+-)' },
          { key: 'combos', icon: '🔥', label: 'Combos (PRA / PR / PA / RA)' },
          { key: 'reb', icon: '💪', label: 'Rebotes (+-)' },
          { key: 'ast', icon: '🤝', label: 'Asistencias (+-)' },
          { key: '3pm', icon: '🌀', label: '3PT Metidos (+-)' },
          { key: 'blk', icon: '🖐️', label: 'Bloqueos (+-)' },
          { key: 'stl', icon: '⚡', label: 'Robos (+-)' },
          { key: 'unders', icon: '🛡️', label: 'Menos Seguros (Bajo Volumen)' },
          { key: 'specials', icon: '👑', label: 'Doble / Triple Doble' },
        ]
      : sport === 'nfl'
      ? [
          { key: 'tds', icon: '🏈', label: 'TDs Anotados / 1er TD' },
          { key: 'passing', icon: '🎯', label: 'Passing (Yds / TD / Comp)' },
          { key: 'rushing', icon: '🏃', label: 'Rushing (Yds / Acarreos)' },
          { key: 'receiving', icon: '🙌', label: 'Receiving (Yds / Rec)' },
          { key: 'unders', icon: '🛡️', label: 'Menos Seguros (Bajo Volumen)' },
          { key: 'fg', icon: '🥾', label: 'Field Goals (Kicker)' },
        ]
      : [
          { key: 'scorers', icon: '⚽', label: 'Anotadores (SÍ / NO)' },
          { key: 'shots', icon: '🎯', label: 'Tiros (Más / Menos)' },
          { key: 'sot', icon: '🥅', label: 'Tiros al Arco (Más / Menos)' },
          { key: 'saves', icon: '🧤', label: 'Atajadas Portero (+-)' },
          { key: 'unders', icon: '🛡️', label: 'Menos Seguros (Bajo Volumen)' },
        ];

  const buckets = new Map(CAT_DEFS.map((c) => [c.key, { ...c, cards: [] }]));
  const matchTag = `${match.home.abbr || match.home.name.slice(0, 3).toUpperCase()} vs ${match.away.abbr || match.away.name.slice(0, 3).toUpperCase()}`;

  const playerById = new Map((players || []).map((p) => [String(p.id), p]));

  for (const pl of players || []) {
    if (outIdSet.has(String(pl.id))) continue; // Apagado en Simulador What-If!

    // V21/V23: Real Season "Con vs Sin Compañero Lesionado" split from gamelog eventIds + Usage Bump fallback!
    const teamOuts = outByTeam[pl.teamSide] || [];
    const outEventSets = teamOuts.map((op) => {
      const fullOp = playerById.get(String(op.id));
      const eids = fullOp?.props?.[0]?.eventIds20 || [];
      return { name: op.name, isTopStar: op.isTopStar, eids: new Set(eids.filter(Boolean)) };
    });

    let usageBumpMult = 1.0;
    let usageBumpNote = '';
    if (teamOuts.length) {
      let bump = 0;
      for (const op of teamOuts) bump += op.isTopStar ? 0.13 : 0.07;
      usageBumpMult = +Math.min(1.28, 1 + bump).toFixed(3);
      usageBumpNote = `⚡ +${Math.round((usageBumpMult - 1) * 100)}% volumen est. sin ${teamOuts.map((x) => x.name).join(', ')}`;
    }

    const projectedBox = computeProjectedBoxScore(pl, match, usageBumpMult);
    const isHomeToday = pl.teamSide === 'home';

    for (const pr of pl.props || []) {
      const catKey = pr.cat || pr.key;
      if (!buckets.has(catKey)) continue;

      // Compute TRUE season Boxscore Split "SIN compañero" when real eventIds overlap!
      let statUsageBumpMult = usageBumpMult;
      let statBumpNote = usageBumpNote;
      if (outEventSets.length && Array.isArray(pr.eventIds20) && pr.eventIds20.length >= 4 && Array.isArray(pr.vals20)) {
        const primaryOut = outEventSets[0];
        if (primaryOut.eids.size >= 3) {
          const withVals = [];
          const withoutVals = [];
          for (let i = 0; i < Math.min(pr.vals20.length, pr.eventIds20.length); i++) {
            const eid = pr.eventIds20[i];
            if (!eid) continue;
            if (primaryOut.eids.has(eid)) withVals.push(pr.vals20[i]);
            else withoutVals.push(pr.vals20[i]);
          }
          if (withoutVals.length >= 2 && withVals.length >= 2) {
            const avgW = withVals.reduce((a, b) => a + b, 0) / withVals.length;
            const avgWo = withoutVals.reduce((a, b) => a + b, 0) / withoutVals.length;
            if (avgW > 0.2) {
              const realRatio = Math.max(0.75, Math.min(1.42, avgWo / avgW));
              statUsageBumpMult = +(realRatio * 0.7 + usageBumpMult * 0.3).toFixed(3);
              const diffPct = Math.round(((avgWo - avgW) / avgW) * 100);
              const sign = diffPct >= 0 ? '+' : '';
              statBumpNote = `📊 REAL SIN ${primaryOut.name}: ${avgWo.toFixed(1)} (${withoutVals.length} PJ) vs ${avgW.toFixed(1)} CON él (${sign}${diffPct}%)`;
            }
          }
        }
      }

      const dvp = computeOpponentDvP(match, pl.teamSide, pl.pos, pr.key);
      const totalMult = +((pr.usageMult || 1) * dvp.mult * statUsageBumpMult).toFixed(3);
      const options = [];
      let mainLineForHits = pr.safeLine;
      let mainDirForHits = 'over';

      if (pr.isBinary) {
        const yesP = +(clampProb(((pr.yesPct ?? pr.evalSafe?.overPct ?? 25) / 100) * dvp.mult * usageBumpMult, 0.04, 0.94) * 100).toFixed(1);
        const noP = +(100 - yesP).toFixed(1);
        const recYes = yesP >= noP;
        mainLineForHits = 0.5;
        mainDirForHits = recYes ? 'over' : 'under';
        options.push({
          uid: `dp::${pl.id}:${pr.key}:yes`,
          btnTop: pr.key === 'g' ? 'Anota · SÍ' : `${pr.label} · SÍ`,
          btnOdds: `~${Math.max(1.06, (100 / Math.max(5, yesP)) * 0.94).toFixed(2)}x`,
          probPct: yesP,
          recommended: recYes,
          tone: 'over',
          pickText: `${pl.name} · ${pr.label}: SÍ`,
          dir: 'over',
        });
        options.push({
          uid: `dp::${pl.id}:${pr.key}:no`,
          btnTop: pr.key === 'g' ? 'No Anota · NO' : `${pr.label} · NO`,
          btnOdds: `~${Math.max(1.06, (100 / Math.max(5, noP)) * 0.94).toFixed(2)}x`,
          probPct: noP,
          recommended: !recYes,
          tone: 'under',
          pickText: `${pl.name} · ${pr.label}: NO`,
          dir: 'under',
        });
      } else if (pr.plusOnly || pr.key === 'tds_any' || pr.key === 'sh' || pr.key === 'st') {
        mainLineForHits = 0.5;
        mainDirForHits = 'over';
        const p1 = pr.vals?.length
          ? evaluateCustomPlayerLine(pr, 0.5, totalMult)?.overPct ?? pr.evalSafe.overPct
          : negBinomOverProb(Math.max(0.25, (pr.avg || 1) * dvp.mult * usageBumpMult), 0.5, 0.08);
        const p2 = pr.vals?.length
          ? evaluateCustomPlayerLine(pr, 1.5, totalMult)?.overPct ?? Math.max(4, +(p1 * 0.35).toFixed(1))
          : negBinomOverProb(Math.max(0.25, (pr.avg || 1) * dvp.mult * usageBumpMult), 1.5, 0.08);
        options.push({
          uid: `dp::${pl.id}:${pr.key}:1plus`,
          btnTop: '1.0+',
          btnOdds: `~${Math.max(1.05, (100 / Math.max(5, p1)) * 0.94).toFixed(2)}x`,
          probPct: p1,
          recommended: p1 >= 52,
          tone: 'over',
          pickText: `${pl.name} · 1.0+ ${pr.label}`,
          dir: 'over',
        });
        options.push({
          uid: `dp::${pl.id}:${pr.key}:2plus`,
          btnTop: '2.0+',
          btnOdds: `~${Math.max(1.08, (100 / Math.max(4, p2)) * 0.94).toFixed(2)}x`,
          probPct: p2,
          recommended: p2 >= 58,
          tone: 'over',
          pickText: `${pl.name} · 2.0+ ${pr.label}`,
          dir: 'over',
        });
        const suInline = computeSafePlayerUnderForStat(pl, pr, match, totalMult);
        if (suInline) {
          options.push({
            uid: `dp::${pl.id}:${pr.key}:under:${suInline.line}`,
            btnTop: `↓ Menos ${suInline.line}`,
            btnOdds: `~${suInline.fairOdds.toFixed(2)}x`,
            probPct: suInline.underPct,
            recommended: suInline.underPct >= 78 && p1 < 75,
            tone: 'under',
            pickText: `${pl.name} · Menos de ${suInline.line} ${pr.label}`,
            dir: 'under',
          });
        }
      } else {
        const line = pr.safeLine;
        const ev = pr.vals?.length ? evaluateCustomPlayerLine(pr, line, totalMult) || pr.evalSafe : pr.evalSafe;
        const isOv = ev.overPct >= ev.underPct;
        mainLineForHits = line;
        mainDirForHits = isOv ? 'over' : 'under';
        options.push({
          uid: `dp::${pl.id}:${pr.key}:over:${line}`,
          btnTop: `+ ${line}`,
          btnOdds: `~${Math.max(1.05, (100 / Math.max(6, ev.overPct)) * 0.94).toFixed(2)}x`,
          probPct: ev.overPct,
          recommended: isOv,
          tone: 'over',
          pickText: `${pl.name} · + ${line} ${pr.label}`,
          dir: 'over',
        });
        options.push({
          uid: `dp::${pl.id}:${pr.key}:under:${line}`,
          btnTop: `- ${line}`,
          btnOdds: `~${Math.max(1.05, (100 / Math.max(6, ev.underPct)) * 0.94).toFixed(2)}x`,
          probPct: ev.underPct,
          recommended: !isOv,
          tone: 'under',
          pickText: `${pl.name} · - ${line} ${pr.label}`,
          dir: 'under',
        });
      }

      const hitRates = computePlayerHitRates(pr, mainLineForHits, isHomeToday, mainDirForHits);
      const bestOpt = [...options].sort((a, b) => b.probPct - a.probPct)[0];

      buckets.get(catKey).cards.push({
        playerId: pl.id,
        name: pl.name,
        pos: pl.pos || '',
        headshot: pl.headshot || '',
        teamName: pl.teamName,
        matchTag,
        statKey: pr.key,
        statLabel: pr.label,
        avg: +(pr.avg * dvp.mult * statUsageBumpMult).toFixed(1),
        rawAvg: pr.avg,
        avg5: pr.avg5,
        avg20: pr.avg20 ?? pr.avg,
        gamesSampled: pr.n20 || pl.gamesSampled || 0,
        sourceTag: pl.sourceTag || (pl.gamesSampled ? `Últimos ${pr.n20 || pl.gamesSampled} PJ` : 'Oficial'),
        hotTrend: pr.hotTrend || '',
        dvp,
        hitRates,
        projectedBox,
        usageBumpNote: statBumpNote,
        bestProbPct: bestOpt?.probPct || 50,
        recNote: bestOpt ? `${bestOpt.btnTop} (${bestOpt.probPct}%)` : '',
        options,
      });

      // V38: Also populate dedicated "🛡️ Menos Seguros (Bajo Volumen)" category for players who DON'T produce this stat!
      if (buckets.has('unders')) {
        const su = computeSafePlayerUnderForStat(pl, pr, match, totalMult);
        if (su) {
          const underHR = pr.vals?.length ? computePlayerHitRates(pr, su.line, isHomeToday, 'under') : null;
          buckets.get('unders').cards.push({
            playerId: pl.id,
            name: pl.name,
            pos: pl.pos || '',
            headshot: pl.headshot || '',
            teamName: pl.teamName,
            matchTag,
            statKey: pr.key,
            statLabel: `${pr.label} (Bajo Vol.)`,
            avg: su.adjAvg,
            rawAvg: pr.avg,
            avg5: pr.avg5,
            avg20: pr.avg20 ?? pr.avg,
            gamesSampled: pr.n20 || pl.gamesSampled || 0,
            sourceTag: su.reason,
            hotTrend: su.isLowProducer ? '🧊 Bajo Volumen' : '🛡️ Techo Seguro',
            dvp,
            hitRates: underHR,
            projectedBox,
            usageBumpNote: statBumpNote,
            bestProbPct: su.underPct,
            recNote: `Menos de ${su.line} (${su.underPct}%)`,
            options: [
              {
                uid: `dp::${pl.id}:${pr.key}:safe_u:${su.line}`,
                btnTop: `↓ Menos ${su.line}`,
                btnOdds: `~${su.fairOdds.toFixed(2)}x`,
                probPct: su.underPct,
                recommended: true,
                tone: 'under',
                pickText: `${pl.name} · Menos de ${su.line} ${pr.label}`,
                dir: 'under',
              },
            ],
          });
        }
      }
    }
  }

  const categories = [];
  for (const b of buckets.values()) {
    if (!b.cards.length) continue;
    b.cards.sort((a, b2) => b2.bestProbPct - a.bestProbPct);
    categories.push(b);
  }

  return {
    supported: true,
    categories,
    note: categories.length
      ? `${categories.length} categoría(s) reales con Hit Rates L5/L10/L20, DvP rival, Box Score proyectado y Usage Bump.`
      : 'ESPN aún no publica gamelogs o titulares individuales para este partido (no se inventa ningún jugador).',
  };
}
