// SportIQ 24/7 v28 — Tactical 10,000-Trial Player×Player (1vs1 All-vs-All) Simulator
// + Official Depth Chart Auto-Replacement & Out-of-Role Detector
// + Roster Diff ("Ausentes y Caras Nuevas vs Último Partido")
// + Free Pre-Match "Paparazzi / Tunnel / Warmup / Beat-Reporter" Radar
// + Style Clash Matrix + 10k Simulated Triples / Steals / Rebounds / Turnovers / Blocks

import { APP_CONFIG } from './config.js';
import { clampProb, normalizeSearchText } from './math.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const tacticalCache = new Map(); // uid -> { ts, data }
const teamBundleCache = new Map(); // leaguePath:teamId -> { ts, data }

const isLocalServer = () =>
  typeof location !== 'undefined' &&
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

const DEPTHCHART_PATHS = new Set(['basketball/nba', 'football/nfl', 'hockey/nhl', 'baseball/mlb']);
const ROSTER_PATHS = new Set([
  'basketball/nba', 'basketball/mens-college-basketball', 'basketball/womens-college-basketball',
  'football/nfl', 'football/college-football', 'hockey/nhl', 'baseball/mlb',
  'soccer/eng.1', 'soccer/esp.1', 'soccer/ita.1', 'soccer/ger.1', 'soccer/fra.1',
  'soccer/mex.1', 'soccer/por.1', 'soccer/ned.1', 'soccer/uefa.champions', 'soccer/usa.1',
]);

async function fetchJsonSmart(url, timeoutMs = 8000) {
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
  const isHttpsVercel =
    typeof location !== 'undefined' &&
    location.protocol === 'https:' &&
    !isLocalServer() &&
    !location.hostname.endsWith('netlify.app');
  const isEspnHost = /site(?:\.web)?\.api\.espn\.com/i.test(url);

  // On Vercel HTTPS, route ESPN depthcharts/roster/schedule through our edge-cached /api/espn?soft=1 proxy FIRST (<150ms, zero CORS/404!)
  if (isHttpsVercel && isEspnHost) {
    try {
      const d = await tryFetch(`/api/espn?soft=1&url=${encodeURIComponent(url)}`);
      if (d && d.ok === false && d.upstreamStatus) return null;
      return d;
    } catch {
      return null;
    }
  }
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      try {
        return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function createRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNorm(rng) {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// =========================================================================
// 1. FREE PAPARAZZI / TUNNEL / WARMUP / BEAT-REPORTER RADAR
// =========================================================================
async function fetchPaparazziWarmupRadar(match) {
  if (typeof location !== 'undefined' && location.protocol === 'https:' && !isLocalServer()) {
    try {
      const qs = new URLSearchParams({
        home: match.home.name,
        away: match.away.name,
        sport: match.sport,
        leaguePath: match.leaguePath || '',
      });
      const r = await fetch(`/api/intel?${qs.toString()}`, { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        if (d?.ok) return d;
      }
    } catch {
      // non-fatal
    }
  }

  // Localhost fallback via server.ps1 /api/proxy (zero CORS!)
  if (isLocalServer()) {
    try {
      const q = `("${match.home.name}" OR "${match.away.name}") ("warming up" OR shootaround OR tunnel OR "not seen" OR "ruled out" OR "starting in place" OR recalled OR calentamiento OR alineacion OR descartado) when:2d`;
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
      const r = await fetch(`${APP_CONFIG.proxyBase}${encodeURIComponent(rssUrl)}&format=text`);
      if (r.ok) {
        const xml = await r.text();
        const doc = new DOMParser().parseFromString(xml, 'text/xml');
        const hNorm = normalizeSearchText(match.home.name);
        const aNorm = normalizeSearchText(match.away.name);
        const items = [];
        for (const it of Array.from(doc.querySelectorAll('item')).slice(0, 12)) {
          const title = it.querySelector('title')?.textContent?.trim() || '';
          const source = it.querySelector('source')?.textContent?.trim() || 'Prensa Estadio';
          const pubDate = it.querySelector('pubDate')?.textContent?.trim() || '';
          const tNorm = normalizeSearchText(title);
          const side = tNorm.includes(hNorm.split(' ')[0])
            ? 'home'
            : tNorm.includes(aNorm.split(' ')[0])
            ? 'away'
            : null;
          if (!side) continue;

          let cls = null;
          if (/\b(not seen|absent|did not travel|ruled out|will not play|scratched|inactive|benched|descartado|no viajo|no calento)\b/i.test(tNorm)) {
            cls = { kind: 'missing_warmup', icon: '🚨', badge: 'NO visto / Baja / Descartado', tone: 'danger', impact: -1 };
          } else if (/\b(recalled|called up|g league|starting in place|signed|cantera|filial|reemplaza|suplente)\b/i.test(tNorm)) {
            cls = { kind: 'new_face_callup', icon: '🆕', badge: 'Suplente nuevo / Reemplazo', tone: 'warn', impact: 0 };
          } else if (/\b(warming up|warmups|shootaround|arrived|tunnel|will play|cleared|will start|calentando|visto en cancha)\b/i.test(tNorm)) {
            cls = { kind: 'seen_warmup', icon: '🟢', badge: 'Visto en cancha / Activo', tone: 'ok', impact: 1 };
          } else if (/\b(lineup|starting xi|alineacion|injury report|questionable|probable|gtd)\b/i.test(tNorm)) {
            cls = { kind: 'lineup_report', icon: '📋', badge: 'Reporte prensa / Pre-XI', tone: 'info', impact: 0 };
          }
          if (!cls) continue;
          const ageMin = pubDate ? Math.max(0, Math.round((Date.now() - new Date(pubDate).getTime()) / 60000)) : null;
          items.push({
            title: title.slice(0, 200),
            source,
            channel: 'Prensa / Calentamiento',
            side,
            teamLabel: side === 'home' ? match.home.name : match.away.name,
            ageMin,
            ...cls,
          });
        }
        return {
          ok: true,
          total: items.length,
          counts: {
            seen: items.filter((x) => x.kind === 'seen_warmup').length,
            missing: items.filter((x) => x.kind === 'missing_warmup').length,
            callups: items.filter((x) => x.kind === 'new_face_callup').length,
            reports: items.filter((x) => x.kind === 'lineup_report').length,
          },
          items: items.slice(0, 10),
        };
      }
    } catch {
      // non-fatal
    }
  }

  return { ok: true, total: 0, counts: { seen: 0, missing: 0, callups: 0, reports: 0 }, items: [] };
}

// =========================================================================
// 2. TEAM DEPTH CHART + ACTIVE ROSTER + LAST COMPLETED GAME BOXSCORE
// =========================================================================
function parseStatVal(labels, stats, ...names) {
  for (const n of names) {
    const idx = labels.findIndex((l) => String(l || '').toUpperCase() === n.toUpperCase());
    if (idx >= 0 && stats[idx] !== undefined) {
      const raw = String(stats[idx]);
      if (raw.includes('-')) {
        const [made, att] = raw.split('-').map(Number);
        return { made: Number.isFinite(made) ? made : 0, att: Number.isFinite(att) ? att : 0, raw };
      }
      const num = parseFloat(raw);
      return Number.isFinite(num) ? num : 0;
    }
  }
  return 0;
}

function extractLastGamePlayers(summary, teamId, sport) {
  const out = { played: [], dnp: [], teamStats: {}, matchDate: '', opponent: '' };
  if (!summary) return out;
  const comp = summary.header?.competitions?.[0];
  out.matchDate = comp?.date || '';
  const oppComp = (comp?.competitors || []).find((c) => String(c.team?.id) !== String(teamId));
  out.opponent = oppComp?.team?.shortDisplayName || oppComp?.team?.displayName || '';

  // Team-level boxscore stats from last game
  const tBox = (summary.boxscore?.teams || []).find((t) => String(t.team?.id) === String(teamId));
  for (const st of tBox?.statistics || []) {
    out.teamStats[String(st.name || st.label || '').toLowerCase()] = st.displayValue;
  }

  // Player-level boxscore from last game
  const pGroup = (summary.boxscore?.players || []).find((t) => String(t.team?.id) === String(teamId));
  if (pGroup?.statistics?.length) {
    const seenIds = new Set();
    for (const block of pGroup.statistics) {
      const labels = block.labels || [];
      for (const a of block.athletes || []) {
        const pid = String(a.athlete?.id || '');
        const name = a.athlete?.displayName || a.athlete?.shortName || '';
        if (!name || (pid && seenIds.has(pid))) continue;
        if (pid) seenIds.add(pid);

        const pos = a.athlete?.position?.abbreviation || '';
        const headshot = a.athlete?.headshot?.href || '';
        if (a.didNotPlay) {
          out.dnp.push({ id: pid, name, pos, reason: a.reason || 'DNP', headshot });
          continue;
        }
        const st = a.stats || [];
        const min = Number(parseStatVal(labels, st, 'MIN', 'TOI') || 0);
        const pts = Number(parseStatVal(labels, st, 'PTS', 'G') || 0);
        const reb = Number(parseStatVal(labels, st, 'REB') || 0);
        const ast = Number(parseStatVal(labels, st, 'AST', 'A') || 0);
        const stl = Number(parseStatVal(labels, st, 'STL') || 0);
        const blk = Number(parseStatVal(labels, st, 'BLK', 'BS') || 0);
        const to = Number(parseStatVal(labels, st, 'TO', 'INT') || 0);
        const tp = parseStatVal(labels, st, '3PT');
        const fg = parseStatVal(labels, st, 'FG');
        const pmRaw = parseStatVal(labels, st, '+/-');
        const plusMinus = typeof pmRaw === 'number' ? pmRaw : 0;

        out.played.push({
          id: pid,
          name,
          pos,
          headshot,
          starter: Boolean(a.starter),
          min,
          pts,
          reb,
          ast,
          stl,
          blk,
          to,
          tpm: typeof tp === 'object' ? tp.made : 0,
          tpa: typeof tp === 'object' ? tp.att : 0,
          fgm: typeof fg === 'object' ? fg.made : 0,
          fga: typeof fg === 'object' ? fg.att : 0,
          plusMinus,
        });
      }
    }
  } else if (sport === 'soccer' && summary.rosters?.length) {
    const rObj = summary.rosters.find((r) => String(r.team?.id) === String(teamId));
    for (const p of rObj?.roster || []) {
      const name = p.athlete?.displayName || '';
      if (!name) continue;
      const entry = {
        id: String(p.athlete?.id || ''),
        name,
        pos: p.position?.abbreviation || '',
        headshot: p.athlete?.headshot?.href || '',
        starter: Boolean(p.starter),
        min: p.starter ? 85 : p.subbedIn ? 25 : 0,
        pts: 0,
        reb: 0,
        ast: 0,
        stl: 0,
        blk: 0,
        to: 0,
        tpm: 0,
        tpa: 0,
        fgm: 0,
        fga: 0,
        plusMinus: 0,
      };
      if (p.starter || p.subbedIn) out.played.push(entry);
      else out.dnp.push({ id: entry.id, name, pos: entry.pos, reason: 'Banca', headshot: entry.headshot });
    }
  }

  out.played.sort((a, b) => (b.starter ? 1 : 0) - (a.starter ? 1 : 0) || b.min - a.min || b.pts - a.pts);
  return out;
}

async function fetchTeamTacticalBundle(leaguePath, teamId, sport, currentEventId) {
  if (!leaguePath || !teamId || leaguePath.includes('euroleague') || leaguePath === 'soccer/all') {
    return null;
  }
  const cacheKey = `${leaguePath}:${teamId}`;
  const cached = teamBundleCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 8 * 60 * 1000) return cached.data;

  const dcUrl = DEPTHCHART_PATHS.has(leaguePath) ? `${ESPN_SITE}/${leaguePath}/teams/${teamId}/depthcharts` : null;
  const rosUrl = ROSTER_PATHS.has(leaguePath) ? `${ESPN_SITE}/${leaguePath}/teams/${teamId}/roster` : null;
  const schUrl = ROSTER_PATHS.has(leaguePath) ? `${ESPN_SITE}/${leaguePath}/teams/${teamId}/schedule` : null;

  const [dcRes, rosRes, schRes] = await Promise.all([
    dcUrl ? fetchJsonSmart(dcUrl, 5500) : Promise.resolve(null),
    rosUrl ? fetchJsonSmart(rosUrl, 5500) : Promise.resolve(null),
    schUrl ? fetchJsonSmart(schUrl, 5500) : Promise.resolve(null),
  ]);

  // Parse Depth Chart positions -> ordered slots [#1 starter, #2 backup, #3 reserve]
  const depthSlots = [];
  const dcRoot = dcRes?.depthchart?.[0]?.positions || null;
  if (dcRoot && typeof dcRoot === 'object') {
    for (const [posKey, posObj] of Object.entries(dcRoot)) {
      const athletes = (posObj?.athletes || []).slice(0, 4).map((a, idx) => ({
        rank: idx + 1,
        id: String(a.id || ''),
        name: a.displayName || a.shortName || '',
        pos: posObj.position?.abbreviation || posKey.toUpperCase(),
        headshot: a.headshot?.href || '',
      }));
      if (athletes.length) {
        depthSlots.push({
          slotKey: posKey.toUpperCase(),
          slotName: posObj.position?.displayName || posKey.toUpperCase(),
          athletes,
        });
      }
    }
  }

  // Parse active roster
  const roster = [];
  const rawAthletes = Array.isArray(rosRes?.athletes)
    ? rosRes.athletes.flatMap((x) => (Array.isArray(x?.items) ? x.items : [x]))
    : [];
  for (const a of rawAthletes) {
    if (!a?.displayName) continue;
    const inj = a.injuries?.[0] || null;
    roster.push({
      id: String(a.id || ''),
      name: a.displayName,
      pos: a.position?.abbreviation || '',
      jersey: a.jersey || '',
      experience: Number(a.experience?.years ?? 0),
      headshot: a.headshot?.href || '',
      status: inj?.status || a.status?.name || 'Active',
      injuryNote: inj?.shortComment || inj?.longComment || '',
    });
  }

  // Find LAST completed game (excluding current event) & fetch its official boxscore
  let lastGame = { played: [], dnp: [], teamStats: {}, matchDate: '', opponent: '' };
  const completed = (schRes?.events || []).filter(
    (ev) => ev?.competitions?.[0]?.status?.type?.completed === true && String(ev.id) !== String(currentEventId)
  );
  const prevEv = completed.length ? completed[completed.length - 1] : null;
  if (prevEv?.id) {
    const prevSum = await fetchJsonSmart(`${ESPN_SITE}/${leaguePath}/summary?event=${prevEv.id}`, 5500);
    lastGame = extractLastGamePlayers(prevSum, teamId, sport);
  }

  const data = { depthSlots, roster, lastGame };
  teamBundleCache.set(cacheKey, { ts: Date.now(), data });
  return data;
}

// =========================================================================
// 3. DEPTH CHART AUTO-REPLACER, OUT-OF-ROLE DETECTOR & ROSTER DIFF
// =========================================================================
function buildTeamTacticalLineup(team, bundle, matchSummary, paparazziItems, side, sport) {
  const injuries = team.injuries || [];
  const outSet = new Set();
  const qSet = new Set();
  const injMap = new Map();

  for (const inj of injuries) {
    const nn = normalizeSearchText(inj.name);
    if (!nn) continue;
    injMap.set(nn, inj);
    if (/out|injured|ir\b|suspended|ruled out|inactive|scratched/i.test(inj.status || '')) outSet.add(nn);
    else if (/doubtful|questionable|day-to-day|dtd|probable|gtd/i.test(inj.status || '')) qSet.add(nn);
  }

  // Also absorb Roster injury flags
  for (const r of bundle?.roster || []) {
    const nn = normalizeSearchText(r.name);
    if (!nn) continue;
    if (/out|injured|ir\b|suspended/i.test(r.status || '')) outSet.add(nn);
    else if (/doubtful|questionable|day-to-day/i.test(r.status || '')) qSet.add(nn);
  }

  // Cross-check Paparazzi / Warmup signals for missing or confirmed players
  const sidePaparazzi = (paparazziItems || []).filter((x) => x.side === side || x.side === 'both');
  const papMissingNames = [];
  const papSeenNames = [];
  for (const p of sidePaparazzi) {
    const tNorm = normalizeSearchText(p.title);
    for (const r of bundle?.roster || []) {
      const last = normalizeSearchText(r.name).split(' ').slice(-1)[0];
      if (last && last.length >= 4 && tNorm.includes(last)) {
        if (p.kind === 'missing_warmup') {
          outSet.add(normalizeSearchText(r.name));
          if (!papMissingNames.includes(r.name)) papMissingNames.push(r.name);
        } else if (p.kind === 'seen_warmup') {
          if (!papSeenNames.includes(r.name)) papSeenNames.push(r.name);
        }
      }
    }
  }

  const lastPlayed = bundle?.lastGame?.played || [];
  const lastByNorm = new Map(lastPlayed.map((p) => [normalizeSearchText(p.name), p]));
  const rosterByNorm = new Map((bundle?.roster || []).map((r) => [normalizeSearchText(r.name), r]));

  const isPlayerOut = (name) => {
    const nn = normalizeSearchText(name);
    if (outSet.has(nn)) return true;
    for (const o of outSet) {
      if (o.length >= 5 && (nn.includes(o) || o.includes(nn))) return true;
    }
    return false;
  };
  const isPlayerHurtPlaying = (name) => {
    const nn = normalizeSearchText(name);
    if (qSet.has(nn)) return true;
    for (const q of qSet) {
      if (q.length >= 5 && (nn.includes(q) || q.includes(nn))) return true;
    }
    return false;
  };

  // Extract official confirmed starters from matchSummary if available
  const officialStarters = [];
  for (const rb of matchSummary?.rosters || []) {
    if (String(rb.team?.id) !== String(team.id)) continue;
    for (const p of rb.roster || []) {
      if (p.starter && p.athlete?.displayName) {
        officialStarters.push({
          id: String(p.athlete.id || ''),
          name: p.athlete.displayName,
          pos: p.position?.abbreviation || '',
          headshot: p.athlete?.headshot?.href || '',
        });
      }
    }
  }

  // Build projected active starting unit + automatic Depth Chart replacements!
  const starters = [];
  const replacements = [];
  const outOfRole = [];
  const usedNames = new Set();

  const slotsToFill =
    sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw' || sport === 'euroleague'
      ? (bundle?.depthSlots || []).slice(0, 5)
      : sport === 'nfl' || sport === 'ncaaf'
      ? (bundle?.depthSlots || []).filter((s) => /QB|RB|WR|TE|LT|CB|DE|LB/i.test(s.slotKey)).slice(0, 6)
      : (bundle?.depthSlots || []).slice(0, 6);

  const enrichPlayer = (pObj, slotPos, depthRank = 1, isReplacement = false, replacedName = '') => {
    const nn = normalizeSearchText(pObj.name);
    const lp = lastByNorm.get(nn) || null;
    const ros = rosterByNorm.get(nn) || null;
    const naturalPos = (ros?.pos || lp?.pos || pObj.pos || slotPos || '').toUpperCase();
    const assignedPos = (slotPos || naturalPos).toUpperCase();
    const posMismatch =
      naturalPos &&
      assignedPos &&
      naturalPos !== assignedPos &&
      !(naturalPos === 'G' && (assignedPos === 'PG' || assignedPos === 'SG')) &&
      !(naturalPos === 'F' && (assignedPos === 'SF' || assignedPos === 'PF')) &&
      !(naturalPos === 'F-C' && (assignedPos === 'PF' || assignedPos === 'C')) &&
      !(naturalPos === 'G-F' && (assignedPos === 'SG' || assignedPos === 'SF'));

    const playingInjured = isPlayerHurtPlaying(pObj.name);
    // Estimate real offensive/defensive rating from last game + depth rank + experience
    const basePts = lp ? lp.pts : depthRank === 1 ? (sport === 'nba' ? 16.5 : 10.5) : depthRank === 2 ? (sport === 'nba' ? 9.5 : 6.2) : 6.0;
    const baseAst = lp ? lp.ast : depthRank === 1 ? 3.5 : 1.8;
    const baseReb = lp ? lp.reb : depthRank === 1 ? 5.2 : 3.1;
    const baseTpm = lp ? lp.tpm : depthRank === 1 ? 1.8 : 0.9;
    const baseStl = lp ? lp.stl : depthRank === 1 ? 1.1 : 0.6;
    const baseBlk = lp ? lp.blk : depthRank === 1 ? 0.7 : 0.4;
    const baseTo = lp ? lp.to : 1.6;
    const baseMin = lp ? lp.min : depthRank === 1 ? 31 : 18;

    let offScore = 54 + Math.min(34, basePts * 1.1 + baseAst * 1.4 + baseTpm * 2.1 - baseTo * 1.5);
    let defScore = 55 + Math.min(28, baseStl * 5.5 + baseBlk * 4.8 + baseReb * 1.2 + (depthRank === 1 ? 4 : -3));
    if (posMismatch) {
      offScore -= 4.5;
      defScore -= 6.0;
      outOfRole.push({
        player: pObj.name,
        naturalPos,
        assignedPos,
        reason: `${pObj.name} (${naturalPos}) cubre rol de ${assignedPos} → pérdida estimada de eficacia defensiva/táctica`,
      });
    }
    if (playingInjured) {
      offScore *= 0.91;
      defScore *= 0.89;
    }
    if (isReplacement) {
      // Reserve forced into starter minutes experiences usage jump but slight efficiency drop
      offScore -= depthRank >= 3 ? 6.5 : 3.2;
      defScore -= depthRank >= 3 ? 5.5 : 2.8;
    }

    return {
      id: pObj.id || ros?.id || '',
      name: pObj.name,
      shortName: pObj.name.split(' ').slice(-1)[0] || pObj.name,
      pos: assignedPos || naturalPos || 'UTIL',
      naturalPos: naturalPos || assignedPos || 'UTIL',
      headshot: pObj.headshot || ros?.headshot || lp?.headshot || '',
      depthRank,
      isReplacement,
      replacedName,
      posMismatch,
      playingInjured,
      playedLastGame: Boolean(lp),
      offScore: +Math.max(35, Math.min(96, offScore)).toFixed(1),
      defScore: +Math.max(35, Math.min(95, defScore)).toFixed(1),
      stats: {
        min: baseMin,
        pts: basePts,
        ast: baseAst,
        reb: baseReb,
        tpm: baseTpm,
        stl: baseStl,
        blk: baseBlk,
        to: baseTo,
      },
    };
  };

  if (officialStarters.length >= 5) {
    for (const os of officialStarters.slice(0, 5)) {
      const nn = normalizeSearchText(os.name);
      if (usedNames.has(nn)) continue;
      usedNames.add(nn);
      starters.push(enrichPlayer(os, os.pos, 1, false, ''));
    }
  } else if (slotsToFill.length >= 3) {
    for (const slot of slotsToFill) {
      const primary = slot.athletes[0];
      if (!primary) continue;
      const primaryOut = isPlayerOut(primary.name);
      let chosen = null;
      let chosenRank = 1;
      for (const cand of slot.athletes) {
        const nn = normalizeSearchText(cand.name);
        if (usedNames.has(nn)) continue;
        if (!isPlayerOut(cand.name)) {
          chosen = cand;
          chosenRank = cand.rank;
          break;
        }
      }
      if (!chosen) chosen = primary;
      usedNames.add(normalizeSearchText(chosen.name));
      const isRepl = primaryOut && chosen.name !== primary.name;
      const enriched = enrichPlayer(chosen, slot.slotKey, chosenRank, isRepl, isRepl ? primary.name : '');
      starters.push(enriched);

      if (isRepl) {
        const origLp = lastByNorm.get(normalizeSearchText(primary.name));
        const newLp = lastByNorm.get(normalizeSearchText(chosen.name));
        const ptsDiff = +((newLp?.pts ?? 9) - (origLp?.pts ?? 16)).toFixed(1);
        replacements.push({
          slot: slot.slotKey,
          outPlayer: primary.name,
          inPlayer: chosen.name,
          inRank: chosenRank,
          ptsImpact: ptsDiff,
          note: `Entra #${chosenRank} ${chosen.name} por ${primary.name} (${slot.slotKey}) · impacto est. ${ptsDiff >= 0 ? '+' : ''}${ptsDiff} pts`,
        });
      }
    }
  } else if (lastPlayed.length >= 3) {
    for (const lp of lastPlayed) {
      if (starters.length >= 5) break;
      if (isPlayerOut(lp.name)) continue;
      usedNames.add(normalizeSearchText(lp.name));
      starters.push(enrichPlayer(lp, lp.pos, lp.starter ? 1 : 2, !lp.starter, ''));
    }
  } else if (team.topLeaders?.length) {
    let idxRank = 0;
    for (const ld of team.topLeaders) {
      if (starters.length >= 5) break;
      const nn = normalizeSearchText(ld.name);
      if (!nn || usedNames.has(nn)) continue;
      usedNames.add(nn);
      const valNum = parseFloat(String(ld.value || ld.displayValue || '0').replace(/[^0-9.]/g, '')) || 0;
      const pEnr = enrichPlayer(
        { id: ld.id || '', name: ld.name, pos: ld.pos || '', headshot: ld.headshot || '' },
        ld.pos || '',
        idxRank === 0 ? 1 : 2,
        false,
        ''
      );
      if (valNum > 0 && !pEnr.playedLastGame) {
        pEnr.offScore = +Math.max(48, Math.min(94, 58 + valNum * 0.85 - idxRank * 2.5)).toFixed(1);
        pEnr.defScore = +Math.max(45, Math.min(88, 60 + (idxRank % 2 === 0 ? 4 : -2))).toFixed(1);
      }
      starters.push(pEnr);
      idxRank++;
    }
  }

  // ROSTER DIFF: Who played LAST GAME vs Who is MISSING or NEW FACE today!
  const missingFromLastGame = [];
  for (const lp of lastPlayed) {
    if (lp.min < 8 && !lp.starter) continue;
    if (isPlayerOut(lp.name) || isPlayerHurtPlaying(lp.name)) {
      const injObj = injMap.get(normalizeSearchText(lp.name));
      const isOut = isPlayerOut(lp.name);
      missingFromLastGame.push({
        name: lp.name,
        pos: lp.pos,
        lastMin: lp.min,
        lastPts: lp.pts,
        status: isOut ? (injObj?.status || 'BAJA / NO VISTO') : (injObj?.status || 'EN DUDA'),
        isOut,
        team: team.name,
      });
    }
  }

  const newFacesToday = [];
  const lastPlayedNormSet = new Set(lastPlayed.map((x) => normalizeSearchText(x.name)));
  const lastDnpNormSet = new Set((bundle?.lastGame?.dnp || []).map((x) => normalizeSearchText(x.name)));

  // Check active depth-chart / roster players who did NOT play in the last game!
  const depthCandidates = (bundle?.depthSlots || []).flatMap((s) =>
    s.athletes.slice(0, 3).map((a) => ({ ...a, slotPos: s.slotKey }))
  );
  const checkedNew = new Set();
  for (const dc of depthCandidates) {
    const nn = normalizeSearchText(dc.name);
    if (!nn || checkedNew.has(nn) || lastPlayedNormSet.has(nn) || isPlayerOut(dc.name)) continue;
    checkedNew.add(nn);
    const ros = rosterByNorm.get(nn);
    const wasDnp = lastDnpNormSet.has(nn);
    newFacesToday.push({
      name: dc.name,
      pos: dc.slotPos || ros?.pos || '',
      team: team.name,
      roleHint:
        dc.rank === 1
          ? 'Regresa al cuadro titular'
          : wasDnp
          ? 'Suplente que no vio minutos el partido pasado'
          : (ros?.experience ?? 2) <= 1
          ? 'Novato / posible subido de filial-G League'
          : 'Rotación / suplente disponible hoy',
      depthRank: dc.rank,
      headshot: dc.headshot || ros?.headshot || '',
    });
  }

  // Bench strength score (critical to catch Bulls-style 93-pt bench explosions!)
  const benchOutCount = Array.from(outSet).length;
  const lastBenchPts = lastPlayed.filter((p) => !p.starter).reduce((s, p) => s + p.pts, 0);
  const benchScore = +Math.max(25, Math.min(95, 55 + Math.min(30, lastBenchPts * 0.55) - benchOutCount * 5.2)).toFixed(1);

  return {
    teamName: team.name,
    confirmedOfficial: officialStarters.length >= 5,
    starters,
    replacements,
    outOfRole,
    missingFromLastGame: missingFromLastGame.slice(0, 6),
    newFacesToday: newFacesToday.slice(0, 6),
    papMissingNames,
    papSeenNames,
    benchScore,
    lastGameOpponent: bundle?.lastGame?.opponent || '',
    lastGameDate: bundle?.lastGame?.matchDate || '',
    outCount: benchOutCount,
  };
}

// =========================================================================
// 4. 1 vs 1 ALL-VS-ALL MATCHUP MATRIX (J1 vs R1, R2, R3, R4, R5)
// =========================================================================
function posMatchCompatibility(offPos, defPos) {
  const o = String(offPos || '').toUpperCase();
  const d = String(defPos || '').toUpperCase();
  if (!o || !d) return 0;
  if (o === d) return 0;
  // Classic basketball size/speed mismatch matrix (Guard vs Center on switch, Big vs Guard in post!)
  const small = new Set(['PG', 'SG', 'G']);
  const wing = new Set(['SF', 'PF', 'F', 'G-F']);
  const big = new Set(['C', 'F-C']);
  if (small.has(o) && big.has(d)) return 5.5; // Speed mismatch on perimeter switch!
  if (big.has(o) && small.has(d)) return 6.2; // Paint/post size mismatch!
  if (wing.has(o) && small.has(d)) return 3.0;
  return 0.5;
}

function computeAllVsAllMatrix(homeUnit, awayUnit, match) {
  const hS = homeUnit.starters.slice(0, 5);
  const aS = awayUnit.starters.slice(0, 5);
  if (hS.length < 2 || aS.length < 2) {
    return { ready: false, pairs: [], homeOffEdge: 0, awayOffEdge: 0, netHomeEdge: 0, topMismatches: [] };
  }

  const hFatPen = match.home.isB2B ? 3.2 : 0;
  const aFatPen = match.away.isB2B ? 3.2 : 0;

  // Build complete N×M grid: EVERY Home starter vs EVERY Away starter (direct + switch!)
  const grid = [];
  const allMismatches = [];
  let sumHomeOff = 0;
  let sumAwayOff = 0;

  for (let i = 0; i < hS.length; i++) {
    const hp = hS[i];
    const rowCells = [];
    let weightedHomeEdge = 0;
    let totalW = 0;

    for (let j = 0; j < aS.length; j++) {
      const ap = aS[j];
      const isDirect = i === j || hp.pos === ap.pos;
      const w = isDirect ? 0.58 : 0.42 / Math.max(1, aS.length - 1);

      const hAttackVsA = hp.offScore - hFatPen - (ap.defScore - aFatPen) + posMatchCompatibility(hp.pos, ap.pos);
      const aAttackVsH = ap.offScore - aFatPen - (hp.defScore - hFatPen) + posMatchCompatibility(ap.pos, hp.pos);
      const duelNet = +(hAttackVsA - aAttackVsH).toFixed(1);

      weightedHomeEdge += duelNet * w;
      totalW += w;

      rowCells.push({
        homePlayer: hp.shortName,
        awayPlayer: ap.shortName,
        homePos: hp.pos,
        awayPos: ap.pos,
        isDirect,
        hOffEdge: +hAttackVsA.toFixed(1),
        aOffEdge: +aAttackVsH.toFixed(1),
        duelNet,
      });

      if (Math.abs(hAttackVsA) >= 8 || Math.abs(aAttackVsH) >= 8) {
        const winner = hAttackVsA >= aAttackVsH ? hp : ap;
        const loser = hAttackVsA >= aAttackVsH ? ap : hp;
        const side = hAttackVsA >= aAttackVsH ? 'home' : 'away';
        const adv = +(Math.max(hAttackVsA, aAttackVsH)).toFixed(1);
        allMismatches.push({
          side,
          team: side === 'home' ? match.home.name : match.away.name,
          attacker: winner.name,
          attackerPos: winner.pos,
          defender: loser.name,
          defenderPos: loser.pos,
          isDirect,
          edge: adv,
          label: `${winner.name} (${winner.pos}) vs ${loser.name} (${loser.pos}) ${isDirect ? '· marca directa' : '· en cambio'}`,
        });
      }
    }

    const avgNet = +(weightedHomeEdge / Math.max(0.1, totalW)).toFixed(1);
    sumHomeOff += Math.max(0, avgNet);
    sumAwayOff += Math.max(0, -avgNet);
    grid.push({
      homePlayer: hp.name,
      homeShort: hp.shortName,
      homePos: hp.pos,
      homeHeadshot: hp.headshot,
      isReplacement: hp.isReplacement,
      playingInjured: hp.playingInjured,
      avgNet,
      cells: rowCells,
    });
  }

  allMismatches.sort((a, b) => b.edge - a.edge);
  const netHomeEdge = +((sumHomeOff - sumAwayOff) / Math.max(1, hS.length)).toFixed(2);

  return {
    ready: true,
    awayCols: aS.map((p) => ({ name: p.name, shortName: p.shortName, pos: p.pos, isReplacement: p.isReplacement, playingInjured: p.playingInjured })),
    rows: grid,
    homeOffEdge: +sumHomeOff.toFixed(1),
    awayOffEdge: +sumAwayOff.toFixed(1),
    netHomeEdge, // positive favors home, negative favors away
    topMismatches: allMismatches.slice(0, 6),
  };
}

// =========================================================================
// 5. STYLE CLASH MATRIX (CHOQUE DE ESTILOS + FUERA DE SU MODO DE JUEGO)
// =========================================================================
function computeStyleClash(match, homeUnit, awayUnit) {
  const sport = match.sport;
  const hR = match.home.realStats || {};
  const aR = match.away.realStats || {};
  const hSt = match.home.standing || {};
  const aSt = match.away.standing || {};

  const hSumTpm = homeUnit.starters.reduce((s, p) => s + (p.stats.tpm || 0), 0);
  const aSumTpm = awayUnit.starters.reduce((s, p) => s + (p.stats.tpm || 0), 0);
  const hSumStl = homeUnit.starters.reduce((s, p) => s + (p.stats.stl || 0), 0);
  const aSumStl = awayUnit.starters.reduce((s, p) => s + (p.stats.stl || 0), 0);
  const hSumBlk = homeUnit.starters.reduce((s, p) => s + (p.stats.blk || 0), 0);
  const aSumBlk = awayUnit.starters.reduce((s, p) => s + (p.stats.blk || 0), 0);
  const hSumReb = homeUnit.starters.reduce((s, p) => s + (p.stats.reb || 0), 0);
  const aSumReb = awayUnit.starters.reduce((s, p) => s + (p.stats.reb || 0), 0);
  const hSumTo = homeUnit.starters.reduce((s, p) => s + (p.stats.to || 0), 0);
  const aSumTo = awayUnit.starters.reduce((s, p) => s + (p.stats.to || 0), 0);

  const clamp100 = (v) => Math.max(20, Math.min(98, Math.round(v)));

  const axes = [];
  if (sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw' || sport === 'euroleague') {
    const hPace = clamp100(50 + ((hR.ptsPG ?? hSt.avgPF ?? (sport === 'nba' ? 113 : 73)) - (sport === 'nba' ? 112 : 72)) * 2.1);
    const aPace = clamp100(50 + ((aR.ptsPG ?? aSt.avgPF ?? (sport === 'nba' ? 113 : 73)) - (sport === 'nba' ? 112 : 72)) * 2.1);
    const hThree = clamp100(46 + (hR.threePG ?? hSumTpm * 1.45) * 3.1);
    const aThree = clamp100(46 + (aR.threePG ?? aSumTpm * 1.45) * 3.1);
    const hPaint = clamp100(44 + (hR.rebPG ?? hSumReb * 1.35) * 0.9 + hSumBlk * 3.5);
    const aPaint = clamp100(44 + (aR.rebPG ?? aSumReb * 1.35) * 0.9 + aSumBlk * 3.5);
    const hPress = clamp100(48 + hSumStl * 6.5 - hSumTo * 1.6);
    const aPress = clamp100(48 + aSumStl * 6.5 - aSumTo * 1.6);
    const hBench = clamp100(homeUnit.benchScore - (match.home.isB2B ? 8 : 0));
    const aBench = clamp100(awayUnit.benchScore - (match.away.isB2B ? 8 : 0));

    axes.push(
      { key: 'pace', label: '⚡ Ritmo y Velocidad', home: hPace, away: aPace, note: Math.abs(hPace - aPace) >= 14 ? 'Choque de ritmo (transición rápida vs juego lento)' : 'Ritmo equilibrado' },
      { key: 'three', label: '🎯 Volumen de Triples (3PT)', home: hThree, away: aThree, note: Math.max(hThree, aThree) >= 75 ? 'Alta amenaza perimetral (riesgo de rachas de 3PT)' : 'Volumen exterior moderado' },
      { key: 'paint', label: '💪 Pintura, Rebotes y Aro', home: hPaint, away: aPaint, note: Math.abs(hPaint - aPaint) >= 12 ? 'Dominio físico interior marcado' : 'Duelo parejo en tableros' },
      { key: 'press', label: '🧤 Presión, Robos y Balón', home: hPress, away: aPress, note: Math.abs(hPress - aPress) >= 12 ? 'Riesgo de pérdidas forzadas en contraataque' : 'Control de balón parejo' },
      { key: 'bench', label: '🪑 Profundidad de Banca / Energía', home: hBench, away: aBench, note: Math.abs(hBench - aBench) >= 14 ? 'Ventaja fuerte en segunda unidad / rotación' : 'Rotaciones similares' }
    );
  } else if (sport === 'soccer') {
    const lH = match.analysis?.poisson?.lambdaHome ?? 1.4;
    const lA = match.analysis?.poisson?.lambdaAway ?? 1.1;
    const hAtk = clamp100(42 + lH * 26);
    const aAtk = clamp100(42 + lA * 26);
    const hDef = clamp100(86 - lA * 22);
    const aDef = clamp100(86 - lH * 22);
    const hPress = clamp100(55 + (hAtk - aDef) * 0.45);
    const aPress = clamp100(55 + (aAtk - hDef) * 0.45);
    const hDepth = clamp100(homeUnit.benchScore);
    const aDepth = clamp100(awayUnit.benchScore);
    axes.push(
      { key: 'atk', label: '⚽ Presión Ofensiva / xG', home: hAtk, away: aAtk, note: lH + lA >= 2.9 ? 'Partido abierto de llegadas constantes' : 'Ritmo táctico cerrado' },
      { key: 'def', label: '🛡️ Solidez Defensiva / Bloque', home: hDef, away: aDef, note: Math.abs(hDef - aDef) >= 14 ? 'Diferencia clara en protección de área' : 'Defensas parejas' },
      { key: 'press', label: '⚡ Transición y Contragolpe', home: hPress, away: aPress, note: 'Velocidad al recuperar el balón' },
      { key: 'bench', label: '🪑 Banquillo y Desgaste (min 65-90)', home: hDepth, away: aDepth, note: 'Capacidad de sostener el cierre' }
    );
  } else {
    const hPf = hSt.pythWinPct ?? 52;
    const aPf = aSt.pythWinPct ?? 52;
    axes.push(
      { key: 'off', label: '⚡ Eficiencia Ofensiva', home: clamp100(hPf + 8), away: clamp100(aPf + 8), note: 'Producción real ajustada' },
      { key: 'def', label: '🛡️ Resistencia Defensiva', home: clamp100(108 - aPf), away: clamp100(108 - hPf), note: 'Capacidad de frenar al rival' },
      { key: 'bench', label: '🪑 Profundidad / Energía', home: clamp100(homeUnit.benchScore), away: clamp100(awayUnit.benchScore), note: 'Impacto de bajas y rotación' }
    );
  }

  const netHomeStyle = +(axes.reduce((s, ax) => s + (ax.home - ax.away), 0) / Math.max(1, axes.length)).toFixed(1);
  const favIsHome = match.analysis?.favSide === 'home';
  const favStyleFavored = favIsHome ? netHomeStyle >= -2 : netHomeStyle <= 2;

  // Identify dominant style mode & out-of-mode risk
  const topHomeAxis = [...axes].sort((a, b) => b.home - a.home)[0];
  const topAwayAxis = [...axes].sort((a, b) => b.away - a.away)[0];
  const styleWarnings = [];
  const threeAx = axes.find((a) => a.key === 'three');
  const benchAx = axes.find((a) => a.key === 'bench');
  if (threeAx && (favIsHome ? threeAx.away >= 72 : threeAx.home >= 72)) {
    styleWarnings.push(`⚠️ Alerta de estilo: el rival (${favIsHome ? match.away.name : match.home.name}) tiene alto volumen exterior (triples) — riesgo de rachas calientes.`);
  }
  if (benchAx && (favIsHome ? benchAx.away - benchAx.home >= 14 : benchAx.home - benchAx.away >= 14)) {
    styleWarnings.push(`⚠️ Alerta de banca: ${favIsHome ? match.away.name : match.home.name} llega con segunda unidad más sana y profunda (+${Math.abs(benchAx.home - benchAx.away)} pts de ventaja en rotación).`);
  }
  if (!favStyleFavored) {
    styleWarnings.push(`⚠️ Choque incómodo: el estilo del rival incomoda el modo de juego favorito de ${match.analysis?.favName}.`);
  }

  return {
    axes,
    netHomeStyle,
    homeBestMode: topHomeAxis?.label || 'Equilibrado',
    awayBestMode: topAwayAxis?.label || 'Equilibrado',
    styleWarnings,
  };
}

// =========================================================================
// 6. 10,000-TRIAL TACTICAL STOCHASTIC SIMULATION (FULL STATS + OUT-OF-MODE)
// =========================================================================
function runTacticalMonteCarlo10k(match, homeUnit, awayUnit, matrix, styleClash, paparazzi) {
  const TRIALS = 10000;
  const sport = match.sport;
  const an = match.analysis || {};
  const favIsHome = an.favSide === 'home';
  const baseFavP = clampProb((an.probPct || 55) / 100, 0.5, 0.95);
  const baseHomeP = favIsHome ? baseFavP : 1 - baseFavP;

  // Compute bounded tactical logit shift from 1v1 matrix + style clash + replacements + paparazzi!
  const matrixShift = Math.max(-0.22, Math.min(0.22, (matrix.netHomeEdge || 0) * 0.016));
  const styleShift = Math.max(-0.18, Math.min(0.18, (styleClash.netHomeStyle || 0) * 0.008));
  const replDeltaH = homeUnit.replacements.reduce((s, r) => s + r.ptsImpact, 0);
  const replDeltaA = awayUnit.replacements.reduce((s, r) => s + r.ptsImpact, 0);
  const replShift = Math.max(-0.24, Math.min(0.24, (replDeltaH - replDeltaA) * 0.018));

  const papH = (paparazzi?.items || []).filter((x) => x.side === 'home').reduce((s, x) => s + (x.impact || 0), 0);
  const papA = (paparazzi?.items || []).filter((x) => x.side === 'away').reduce((s, x) => s + (x.impact || 0), 0);
  const papShift = Math.max(-0.14, Math.min(0.14, (papH - papA) * 0.045));

  const baseLogit = Math.log(baseHomeP / (1 - baseHomeP));
  const adjHomeP = clampProb(1 / (1 + Math.exp(-(baseLogit + matrixShift + styleShift + replShift + papShift))), 0.06, 0.95);
  const adjFavP = favIsHome ? adjHomeP : 1 - adjHomeP;

  // Out-of-preferred-mode probability (what if the favorite's #1 tactical weapon is neutralized?)
  const benchResilience = favIsHome ? homeUnit.benchScore : awayUnit.benchScore;
  const modeDropLogit = benchResilience >= 65 ? -0.34 : -0.52;
  const outOfModeFavP = clampProb(1 / (1 + Math.exp(-(Math.log(adjFavP / (1 - adjFavP)) + modeDropLogit))), 0.15, 0.90);

  const rng = createRng(`tac10k_${match.uid}_${Math.round(adjHomeP * 1000)}`);
  const sigmaM = sport === 'soccer' ? 1.42 : sport === 'nhl' ? 1.92 : sport === 'nba' ? 12.1 : sport === 'ncaab' ? 11.4 : 13.4;
  const muHome = (Math.log(adjHomeP / (1 - adjHomeP)) / 1.702) * sigmaM;

  // Realistic stat baselines (from real team stats + active starting unit)
  const hR = match.home.realStats || {};
  const aR = match.away.realStats || {};
  const isBasket = sport === 'nba' || sport === 'ncaab' || sport === 'ncaaw' || sport === 'euroleague';

  const base3pmH = hR.threePG ?? (sport === 'nba' ? 13.1 : 7.6);
  const base3pmA = aR.threePG ?? (sport === 'nba' ? 12.8 : 7.4);
  const baseRebH = hR.rebPG ?? (sport === 'nba' ? 43.8 : 34.5);
  const baseRebA = aR.rebPG ?? (sport === 'nba' ? 43.2 : 34.0);
  const baseAstH = hR.astPG ?? (sport === 'nba' ? 26.2 : 13.8);
  const baseAstA = aR.astPG ?? (sport === 'nba' ? 25.5 : 13.2);
  const baseStlH = Math.max(4.5, homeUnit.starters.reduce((s, p) => s + p.stats.stl, 0) * 1.32 || (sport === 'nba' ? 7.8 : 6.4));
  const baseStlA = Math.max(4.5, awayUnit.starters.reduce((s, p) => s + p.stats.stl, 0) * 1.32 || (sport === 'nba' ? 7.5 : 6.1));
  const baseBlkH = Math.max(2.5, homeUnit.starters.reduce((s, p) => s + p.stats.blk, 0) * 1.28 || (sport === 'nba' ? 5.1 : 3.4));
  const baseBlkA = Math.max(2.5, awayUnit.starters.reduce((s, p) => s + p.stats.blk, 0) * 1.28 || (sport === 'nba' ? 4.8 : 3.2));
  const baseToH = Math.max(8, homeUnit.starters.reduce((s, p) => s + p.stats.to, 0) * 1.45 || (sport === 'nba' ? 13.6 : 12.2));
  const baseToA = Math.max(8, awayUnit.starters.reduce((s, p) => s + p.stats.to, 0) * 1.45 || (sport === 'nba' ? 13.9 : 12.5));

  let winsHome = 0;
  let winsFav = 0;
  let upsetRiskCount = 0;
  let sum3pm = 0, sumStl = 0, sumReb = 0, sumBlk = 0, sumTo = 0, sumAst = 0;
  let sumCorners = 0, sumCards = 0, sumShots = 0;

  // V29 Full Margin / Outcome Distribution Bands across all 10,000 trials!
  const bandThr = isBasket ? 6 : sport === 'soccer' ? 1.5 : sport === 'nhl' ? 1.5 : 7;
  let bDogBig = 0, bDogClose = 0, bTight = 0, bFavClose = 0, bFavBig = 0;

  for (let t = 0; t < TRIALS; t++) {
    const zGame = randNorm(rng);
    const zThreeH = randNorm(rng);
    const zThreeA = randNorm(rng);
    const zPace = randNorm(rng);

    // Correlated 3-point shooting hot/cold streaks directly swing margin (just like Bulls 21/41 3PT!)
    const threeSwing = isBasket ? (zThreeH - zThreeA) * (sport === 'nba' ? 2.6 : 2.1) : 0;
    const margin = muHome + zGame * sigmaM * 0.93 + threeSwing;

    if (margin > 0) winsHome++;
    const favMargin = favIsHome ? margin : -margin;
    if (favMargin > 0) winsFav++;
    else if (Math.abs(favMargin) >= (isBasket ? 10 : sport === 'soccer' ? 2 : 7)) upsetRiskCount++;

    if (favMargin >= bandThr) bFavBig++;
    else if (favMargin > 0.45) bFavClose++;
    else if (favMargin >= -0.45) bTight++;
    else if (favMargin > -bandThr) bDogClose++;
    else bDogBig++;

    if (isBasket) {
      const paceM = Math.max(0.86, Math.min(1.16, 1 + zPace * 0.065));
      sum3pm += Math.max(4, (base3pmH + zThreeH * 3.1 + base3pmA + zThreeA * 3.1) * paceM);
      sumStl += Math.max(4, (baseStlH + baseStlA + randNorm(rng) * 3.2) * paceM);
      sumReb += Math.max(40, (baseRebH + baseRebA + randNorm(rng) * 7.2) * paceM);
      sumBlk += Math.max(2, baseBlkH + baseBlkA + randNorm(rng) * 2.4);
      sumTo += Math.max(12, (baseToH + baseToA + randNorm(rng) * 4.4) * paceM);
      sumAst += Math.max(16, (baseAstH + baseAstA + randNorm(rng) * 6.0) * paceM);
    } else if (sport === 'soccer') {
      const openM = Math.max(0.75, Math.min(1.3, 1 + zPace * 0.14));
      const lTot = (an.poisson?.expectedTotal || 2.55) * openM;
      sumCorners += Math.max(3, 8.6 + lTot * 0.72 + randNorm(rng) * 2.4);
      sumCards += Math.max(0, 3.7 + randNorm(rng) * 1.45);
      sumShots += Math.max(10, 18.5 + lTot * 2.9 + randNorm(rng) * 4.2);
    }
  }

  const simFavPct = +((winsFav / TRIALS) * 100).toFixed(1);
  const simHomePct = +((winsHome / TRIALS) * 100).toFixed(1);
  const simAwayPct = +(100 - simHomePct).toFixed(1);
  const tacticalDeltaPct = +(simFavPct - (an.probPct || 55)).toFixed(1);

  const statProjections = isBasket
    ? [
        { icon: '🎯', label: 'Triples (3PM)', avg: +(sum3pm / TRIALS).toFixed(1), homeAvg: +base3pmH.toFixed(1), awayAvg: +base3pmA.toFixed(1) },
        { icon: '🧤', label: 'Robos (STL)', avg: +(sumStl / TRIALS).toFixed(1), homeAvg: +baseStlH.toFixed(1), awayAvg: +baseStlA.toFixed(1) },
        { icon: '🏀', label: 'Rebotes (REB)', avg: +(sumReb / TRIALS).toFixed(1), homeAvg: +baseRebH.toFixed(1), awayAvg: +baseRebA.toFixed(1) },
        { icon: '🎯', label: 'Asistencias (AST)', avg: +(sumAst / TRIALS).toFixed(1), homeAvg: +baseAstH.toFixed(1), awayAvg: +baseAstA.toFixed(1) },
        { icon: '🖐️', label: 'Bloqueos (BLK)', avg: +(sumBlk / TRIALS).toFixed(1), homeAvg: +baseBlkH.toFixed(1), awayAvg: +baseBlkA.toFixed(1) },
        { icon: '🔄', label: 'Pérdidas (TO)', avg: +(sumTo / TRIALS).toFixed(1), homeAvg: +baseToH.toFixed(1), awayAvg: +baseToA.toFixed(1) },
      ]
    : sport === 'soccer'
    ? [
        { icon: '🚩', label: 'Tiros de Esquina', avg: +(sumCorners / TRIALS).toFixed(1), homeAvg: null, awayAvg: null },
        { icon: '🎯', label: 'Remates Totales', avg: +(sumShots / TRIALS).toFixed(1), homeAvg: null, awayAvg: null },
        { icon: '🟨', label: 'Tarjetas Totales', avg: +(sumCards / TRIALS).toFixed(1), homeAvg: null, awayAvg: null },
      ]
    : [];

  // V29 Lineup Sensitivity: exact Win% shift if #1 highest-impact starter on each team sits!
  const topH = [...(homeUnit.starters || [])].sort((a, b) => (b.offScore + b.defScore) - (a.offScore + a.defScore))[0];
  const topA = [...(awayUnit.starters || [])].sort((a, b) => (b.offScore + b.defScore) - (a.offScore + a.defScore))[0];
  const starDeltaLogit = (p) => (p ? Math.min(0.42, Math.max(0.14, ((p.offScore + p.defScore) - 105) * 0.0085)) : 0.22);
  const favLogit = Math.log(clampProb(simFavPct / 100, 0.05, 0.95) / (1 - clampProb(simFavPct / 100, 0.05, 0.95)));
  const favStar = favIsHome ? topH : topA;
  const dogStar = favIsHome ? topA : topH;
  const ifFavStarOutPct = +(clampProb(1 / (1 + Math.exp(-(favLogit - starDeltaLogit(favStar)))), 0.08, 0.94) * 100).toFixed(1);
  const ifDogStarOutPct = +(clampProb(1 / (1 + Math.exp(-(favLogit + starDeltaLogit(dogStar)))), 0.08, 0.96) * 100).toFixed(1);

  const uLbl = isBasket ? 'pts' : sport === 'soccer' || sport === 'nhl' ? 'goles' : 'pts';
  const marginDist = [
    { label: `${an.dogName || 'Rival'} +${bandThr} ${uLbl}`, pct: +((bDogBig / TRIALS) * 100).toFixed(1), tone: 'dog-hi' },
    { label: `${an.dogName || 'Rival'} 1–${Math.floor(bandThr)}`, pct: +((bDogClose / TRIALS) * 100).toFixed(1), tone: 'dog-lo' },
    { label: sport === 'soccer' ? 'Empate' : 'Cierre / OT', pct: +((bTight / TRIALS) * 100).toFixed(1), tone: 'mid' },
    { label: `${an.favName || 'Fav'} 1–${Math.floor(bandThr)}`, pct: +((bFavClose / TRIALS) * 100).toFixed(1), tone: 'fav-lo' },
    { label: `${an.favName || 'Fav'} +${bandThr} ${uLbl}`, pct: +((bFavBig / TRIALS) * 100).toFixed(1), tone: 'fav-hi' },
  ];

  return {
    trials: TRIALS,
    simFavPct,
    simHomePct,
    simAwayPct,
    tacticalDeltaPct,
    outOfModeFavPct: +(outOfModeFavP * 100).toFixed(1),
    heavyUpsetRiskPct: +((upsetRiskCount / TRIALS) * 100).toFixed(1),
    marginDist,
    sensitivity: {
      favStarName: favStar?.name || null,
      ifFavStarOutPct,
      favDropPct: +(ifFavStarOutPct - simFavPct).toFixed(1),
      dogStarName: dogStar?.name || null,
      ifDogStarOutPct,
      dogGainPct: +(ifDogStarOutPct - simFavPct).toFixed(1),
    },
    statProjections,
    drivers: {
      matrixShift: +(matrixShift * 100).toFixed(1),
      styleShift: +(styleShift * 100).toFixed(1),
      replShift: +(replShift * 100).toFixed(1),
      papShift: +(papShift * 100).toFixed(1),
    },
  };
}

// =========================================================================
// 7. MASTER PUBLIC ENTRYPOINT + SLEEK UI RENDERER (BLACK-BOX CLEAN!)
// =========================================================================
export async function fetchTacticalMatchIntel(match, rawSummary = null) {
  if (!match?.uid) return null;
  const cached = tacticalCache.get(match.uid);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) return cached.data;

  const [homeBundle, awayBundle, paparazzi] = await Promise.all([
    fetchTeamTacticalBundle(match.leaguePath, match.home.id, match.sport, match.espnEventId).catch(() => null),
    fetchTeamTacticalBundle(match.leaguePath, match.away.id, match.sport, match.espnEventId).catch(() => null),
    fetchPaparazziWarmupRadar(match).catch(() => ({ ok: true, total: 0, counts: { seen: 0, missing: 0, callups: 0, reports: 0 }, items: [] })),
  ]);

  const homeUnit = buildTeamTacticalLineup(match.home, homeBundle, rawSummary, paparazzi.items, 'home', match.sport);
  const awayUnit = buildTeamTacticalLineup(match.away, awayBundle, rawSummary, paparazzi.items, 'away', match.sport);
  const matrix = computeAllVsAllMatrix(homeUnit, awayUnit, match);
  const styleClash = computeStyleClash(match, homeUnit, awayUnit);
  const sim10k = runTacticalMonteCarlo10k(match, homeUnit, awayUnit, matrix, styleClash, paparazzi);

  const data = {
    fetchedAt: Date.now(),
    homeUnit,
    awayUnit,
    paparazzi,
    matrix,
    styleClash,
    sim10k,
  };
  tacticalCache.set(match.uid, { ts: Date.now(), data });
  match._tacticalIntel = data;
  return data;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderTacticalMatchupPanel(match, tac) {
  if (!tac) {
    return `<div class="deep-card" style="margin-top:10px"><p style="font-size:12px;color:#94a3b8;margin:0">⏳ Analizando duelos 1 vs 1, choque de estilos, rotación de suplentes y reportes de calentamiento...</p></div>`;
  }

  const { homeUnit, awayUnit, paparazzi, matrix, styleClash, sim10k } = tac;
  const allMissing = [...homeUnit.missingFromLastGame, ...awayUnit.missingFromLastGame];
  const allNewFaces = [...homeUnit.newFacesToday, ...awayUnit.newFacesToday];
  const allRepls = [...homeUnit.replacements.map((r) => ({ ...r, team: match.home.name })), ...awayUnit.replacements.map((r) => ({ ...r, team: match.away.name }))];
  const allOutOfRole = [...homeUnit.outOfRole.map((r) => ({ ...r, team: match.home.name })), ...awayUnit.outOfRole.map((r) => ({ ...r, team: match.away.name }))];

  // A) Paparazzi / Warmup / Stadium Reporter Signals
  const papHtml = paparazzi?.items?.length
    ? paparazzi.items
        .slice(0, 6)
        .map(
          (it) => `
          <div class="tac-feed-item tone-${esc(it.tone)}">
            <span class="tac-feed-badge">${it.icon} ${esc(it.badge)} · <strong>${esc(it.teamLabel)}</strong></span>
            <div class="tac-feed-title">${esc(it.title)}</div>
            <div class="tac-feed-meta">${esc(it.source)} · ${esc(it.channel)}${it.ageMin !== null ? ` · hace ${it.ageMin < 60 ? `${it.ageMin}m` : `${Math.round(it.ageMin / 60)}h`}` : ''}</div>
          </div>`
        )
        .join('')
    : `<div class="tac-empty-note">Sin reportes extraordinarios de calentamiento o túnel en las últimas horas — planteles operando bajo lista oficial.</div>`;

  // B) Roster Diff (Ausentes vs Caras Nuevas respecto al último partido)
  const missingHtml = allMissing.length
    ? allMissing
        .map(
          (m) =>
            `<span class="tac-chip ${m.isOut ? 'chip-red' : 'chip-amber'}">${m.isOut ? '🚨' : '⚠️'} <strong>${esc(m.name)}</strong> (${esc(m.team)} · ${esc(m.pos)}) — ${esc(m.status)} · Último juego: ${m.lastMin}m / ${m.lastPts} pts</span>`
        )
        .join('')
    : `<span class="tac-chip chip-ok">✅ Todos los jugadores clave del último partido aparecen activos</span>`;

  const newFacesHtml = allNewFaces.length
    ? allNewFaces
        .map(
          (nf) =>
            `<span class="tac-chip chip-blue">🆕 <strong>${esc(nf.name)}</strong> (${esc(nf.team)} · ${esc(nf.pos)}) — ${esc(nf.roleHint)}</span>`
        )
        .join('')
    : `<span class="tac-chip chip-muted">Sin caras nuevas fuera de la rotación del último partido</span>`;

  // C) Depth Chart Auto-Replacements + Out-of-Role Alerts
  const replHtml = allRepls.length
    ? allRepls
        .map(
          (r) =>
            `<div class="tac-repl-row">🔄 <strong>${esc(r.team)} (${esc(r.slot)}):</strong> Sale <s>${esc(r.outPlayer)}</s> → Entra <strong>${esc(r.inPlayer)}</strong> <span class="tac-delta ${r.ptsImpact >= 0 ? 'pos' : 'neg'}">${r.ptsImpact >= 0 ? '+' : ''}${r.ptsImpact} pts est.</span></div>`
        )
        .join('')
    : `<div class="tac-empty-note">✅ Cuadros titulares sin cambios forzados por lesión en sus posiciones #1.</div>`;

  const oorHtml = allOutOfRole.length
    ? `<div class="tac-oor-box">${allOutOfRole.map((o) => `<div>⚠️ <strong>${esc(o.team)}:</strong> ${esc(o.reason)}</div>`).join('')}</div>`
    : '';

  // D) 1 vs 1 All-vs-All Matchup Matrix Table (5×5)
  const matrixHtml = matrix.ready
    ? `
      <div class="mt-table-scroll">
        <table class="tac-matrix-table">
          <thead>
            <tr>
              <th>🏠 ${esc(match.home.name)} \\ ✈️ ${esc(match.away.name)}</th>
              ${matrix.awayCols
                .map(
                  (c) =>
                    `<th><div>${esc(c.shortName)}</div><small>${esc(c.pos)}${c.isReplacement ? ' 🔄' : ''}${c.playingInjured ? ' 🩹' : ''}</small></th>`
                )
                .join('')}
              <th>Neto</th>
            </tr>
          </thead>
          <tbody>
            ${matrix.rows
              .map(
                (r) => `
                <tr>
                  <td class="tac-row-head"><strong>${esc(r.homeShort)}</strong> <small>${esc(r.homePos)}${r.isReplacement ? ' 🔄' : ''}${r.playingInjured ? ' 🩹' : ''}</small></td>
                  ${r.cells
                    .map((cell) => {
                      const cls = cell.duelNet >= 5 ? 'cell-hi' : cell.duelNet <= -5 ? 'cell-lo' : 'cell-mid';
                      return `<td class="${cls}${cell.isDirect ? ' cell-direct' : ''}" title="${esc(cell.homePlayer)} (${esc(cell.homePos)}) vs ${esc(cell.awayPlayer)} (${esc(cell.awayPos)}): ${cell.duelNet >= 0 ? '+' : ''}${cell.duelNet}">${cell.duelNet >= 0 ? '+' : ''}${cell.duelNet}</td>`;
                    })
                    .join('')}
                  <td class="${r.avgNet >= 2 ? 'cell-hi' : r.avgNet <= -2 ? 'cell-lo' : 'cell-mid'}"><strong>${r.avgNet >= 0 ? '+' : ''}${r.avgNet}</strong></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${
        matrix.topMismatches.length
          ? `<div class="tac-mismatches">${matrix.topMismatches
              .slice(0, 4)
              .map(
                (mm) =>
                  `<div class="tac-mm-pill">⚔️ <strong>${esc(mm.team)}:</strong> ${esc(mm.label)} <span class="tac-delta pos">+${mm.edge}</span></div>`
              )
              .join('')}</div>`
          : ''
      }`
    : `<div class="tac-empty-note">Duelo 1 vs 1 individual disponible en ligas con alineación/boxscore por jugador publicado.</div>`;

  // E) Style Clash Comparative Bars
  const styleHtml = styleClash.axes
    .map(
      (ax) => `
      <div class="tac-style-row">
        <div class="tac-style-head">
          <span>${ax.label}</span>
          <span><strong>${ax.home}</strong> vs <strong>${ax.away}</strong></span>
        </div>
        <div class="tac-style-bars">
          <div class="tac-sb-side left"><div class="tac-sb-fill h" style="width:${ax.home}%"></div></div>
          <div class="tac-sb-side right"><div class="tac-sb-fill a" style="width:${ax.away}%"></div></div>
        </div>
        <div class="tac-style-note">${esc(ax.note)}</div>
      </div>`
    )
    .join('');

  // F) 10,000-Trial Tactical Simulation Output + Stat Bars
  const simStatsHtml = sim10k.statProjections.length
    ? `<div class="tac-sim-stats">${sim10k.statProjections
        .map(
          (st) => `
          <div class="tac-stat-box">
            <div class="tac-stat-lbl">${st.icon} ${esc(st.label)}</div>
            <div class="tac-stat-val">${st.avg}</div>
            ${st.homeAvg !== null ? `<div class="tac-stat-sub">${esc(match.home.name)} ${st.homeAvg} · ${esc(match.away.name)} ${st.awayAvg}</div>` : ''}
          </div>`
        )
        .join('')}</div>`
    : '';

  const deltaColor = sim10k.tacticalDeltaPct >= 1 ? '#34d399' : sim10k.tacticalDeltaPct <= -1 ? '#f87171' : '#94a3b8';
  const kp = match.analysis?.kenpom || null;
  const unc = kp?.uncertainty || null;

  // G) Margin / Score Distribution Histogram (10,000 trials) + Lineup Sensitivity
  const distHtml = sim10k.marginDist?.length
    ? `<div class="tac-dist-block">
         <div class="tac-sub-title" style="margin-top:10px">📊 Distribución de Resultados en 10,000 Simulaciones${match.sport === 'soccer' && match.analysis?.poisson?.topScores?.length ? ` · Top Marcadores: ${match.analysis.poisson.topScores.slice(0, 4).map((s) => `${s.score} (${s.pct}%)`).join(' · ')}` : ''}</div>
         <div class="tac-dist-bars">
           ${sim10k.marginDist
             .map(
               (b) => `
               <div class="tac-db-col">
                 <div class="tac-db-pct">${b.pct}%</div>
                 <div class="tac-db-track"><div class="tac-db-fill ${b.tone}" style="height:${Math.max(6, Math.min(100, b.pct * 1.45))}%"></div></div>
                 <div class="tac-db-lbl">${esc(b.label)}</div>
               </div>`
             )
             .join('')}
         </div>
       </div>`
    : '';

  const sensHtml =
    sim10k.sensitivity?.favStarName || sim10k.sensitivity?.dogStarName
      ? `<div class="tac-sens-strip">
           ${
             sim10k.sensitivity.favStarName
               ? `<div class="tac-sens-pill neg">⚡ Sensibilidad si NO juega <strong>${esc(sim10k.sensitivity.favStarName)}</strong>: ${esc(match.analysis?.favName)} baja a <strong>${sim10k.sensitivity.ifFavStarOutPct}%</strong> (${sim10k.sensitivity.favDropPct}%)</div>`
               : ''
           }
           ${
             sim10k.sensitivity.dogStarName
               ? `<div class="tac-sens-pill pos">⚡ Sensibilidad si NO juega <strong>${esc(sim10k.sensitivity.dogStarName)}</strong>: ${esc(match.analysis?.favName)} sube a <strong>${sim10k.sensitivity.ifDogStarOutPct}%</strong> (+${sim10k.sensitivity.dogGainPct}%)</div>`
               : ''
           }
         </div>`
      : '';

  const effStripHtml = kp
    ? `<div class="tac-eff-strip">
         <span>📐 <strong>Eficiencia Ajustada:</strong> ${esc(match.home.name)} Of. <strong>${kp.home.adjOE}</strong> / Def. <strong>${kp.home.adjDE}</strong> (Neto ${kp.home.adjEM >= 0 ? '+' : ''}${kp.home.adjEM}) vs ${esc(match.away.name)} Of. <strong>${kp.away.adjOE}</strong> / Def. <strong>${kp.away.adjDE}</strong> (Neto ${kp.away.adjEM >= 0 ? '+' : ''}${kp.away.adjEM})</span>
         ${unc ? `<span>🎯 <strong>Intervalo Calibrado 90%:</strong> ${unc.probLow}% – ${unc.probHigh}% (${esc(unc.grade)})</span>` : ''}
       </div>`
    : '';

  return `
    <div class="tac-wrap">
      <!-- 1. TACTICAL 10,000 SIM SUMMARY + OUT-OF-MODE STRESS TEST + MARGIN HISTOGRAM -->
      <div class="deep-card tac-hero-card">
        <div class="tac-sec-head">
          <h4>🎯 Simulación Táctica 10,000 Escenarios (1 vs 1 · Estilos · Suplentes · Calentamiento)</h4>
          <span class="tag-mini" style="background:rgba(56,189,248,0.16);color:#38bdf8">${homeUnit.confirmedOfficial || awayUnit.confirmedOfficial ? '✅ Titulares Oficiales' : '📋 Rotación Proyectada'}</span>
        </div>
        ${effStripHtml}
        <div class="tac-kpi-strip">
          <div class="tac-kpi">
            <span>Probabilidad Táctica 10k</span>
            <strong>${esc(match.analysis?.favName)} ${sim10k.simFavPct}%</strong>
            <small style="color:${deltaColor}">${sim10k.tacticalDeltaPct >= 0 ? '+' : ''}${sim10k.tacticalDeltaPct}% ajuste por 1vs1 y estilos</small>
          </div>
          <div class="tac-kpi">
            <span>Si lo sacan de su modo</span>
            <strong style="color:${sim10k.outOfModeFavPct >= 55 ? '#34d399' : '#fbbf24'}">${sim10k.outOfModeFavPct}%</strong>
            <small>Modo ideal: ${esc(match.analysis?.favSide === 'home' ? styleClash.homeBestMode : styleClash.awayBestMode)}</small>
          </div>
          <div class="tac-kpi">
            <span>Riesgo de Sorpresa Fuerte</span>
            <strong style="color:${sim10k.heavyUpsetRiskPct >= 22 ? '#f87171' : '#34d399'}">${sim10k.heavyUpsetRiskPct}%</strong>
            <small>Banca: ${esc(match.home.name)} ${homeUnit.benchScore} vs ${esc(match.away.name)} ${awayUnit.benchScore}</small>
          </div>
        </div>
        ${simStatsHtml}
        ${distHtml}
        ${sensHtml}
      </div>

      <!-- 2. ZONE OF PLAY: PAPARAZZI / WARMUP RADAR + ROSTER DIFF (AUSENTES & CARAS NUEVAS) -->
      <div class="deep-grid" style="margin-top:10px">
        <div class="deep-card">
          <h4>📸 Radar de Calentamiento, Túnel y Reportes de Estadio</h4>
          <div class="tac-feed-list">${papHtml}</div>
        </div>
        <div class="deep-card">
          <h4>🔎 Zona de Juego: Ausentes y Caras Nuevas vs Último Partido</h4>
          <div class="tac-sub-title">🚨 Jugaron el último partido y hoy son baja / duda:</div>
          <div class="tac-chips">${missingHtml}</div>
          <div class="tac-sub-title" style="margin-top:8px">🆕 Caras nuevas / Suplentes disponibles que NO jugaron el último juego:</div>
          <div class="tac-chips">${newFacesHtml}</div>
          <div class="tac-sub-title" style="margin-top:8px">🔄 Reemplazos automáticos en la rotación:</div>
          ${replHtml}
          ${oorHtml}
        </div>
      </div>

      <!-- 3. 1 vs 1 ALL-VS-ALL MATRIX + STYLE CLASH -->
      <div class="deep-grid" style="margin-top:10px">
        <div class="deep-card">
          <h4>⚔️ Matriz 1 vs 1 Todos contra Todos (Marca Directa + Cambios)</h4>
          <p class="tac-hint">Verde (+): ventaja de ${esc(match.home.name)} · Rojo (-): ventaja de ${esc(match.away.name)} · Borde blanco: marca directa · 🔄 suplente entra · 🩹 jugando tocado.</p>
          ${matrixHtml}
        </div>
        <div class="deep-card">
          <h4>🔥 Choque de Estilos (${esc(match.home.name)} izq. vs ${esc(match.away.name)} der.)</h4>
          <div class="tac-style-list">${styleHtml}</div>
          ${
            styleClash.styleWarnings.length
              ? `<div class="tac-warn-box">${styleClash.styleWarnings.map((w) => `<div>${esc(w)}</div>`).join('')}</div>`
              : `<div class="tac-empty-note" style="margin-top:8px">✅ Sin choque de estilos desfavorable para ${esc(match.analysis?.favName)}.</div>`
          }
        </div>
      </div>
    </div>
  `;
}
