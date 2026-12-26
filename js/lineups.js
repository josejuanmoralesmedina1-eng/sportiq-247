// SportIQ 24/7 v10 SUPER TITAN — Automated 5-Minute Multi-Region Pre-Match Lineup & Star-Scratch Monitor
// Checks imminent matches (<= 90 min to kickoff) every 5 minutes across:
//  1) Official ESPN Summary Rosters (confirmed Starting XI / Starting 5 + formation + late scratches)
//  2) Region-Specific Official Press & Beat Reporters (Europe, LatAm/MX, Saudi/Asia CR7, Africa CAF, USA)
// Detects benched/rotated stars BEFORE kickoff, recalculates probability automatically & triggers 24/7 alerts!

import { APP_CONFIG, getTier } from './config.js';
import { bayesianLogitFuse, computeEVandKelly, normalizeSearchText } from './math.js';

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports';
const lineupCheckCache = new Map(); // uid -> { ts, data }

const isLocalServer = () =>
  location.protocol !== 'file:' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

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
  try {
    return await tryFetch(url);
  } catch {
    if (isLocalServer()) {
      return await tryFetch(APP_CONFIG.proxyBase + encodeURIComponent(url));
    }
    if (location.protocol === 'https:' && /site(?:\.web)?\.api\.espn\.com/i.test(url)) {
      return await tryFetch(`/api/espn?url=${encodeURIComponent(url)}`);
    }
    throw new Error('lineup_fetch_err');
  }
}

async function fetchWarmupIntelSmart(match) {
  if (location.protocol === 'https:' && !isLocalServer()) {
    try {
      const qs = new URLSearchParams({
        home: match.home.name,
        away: match.away.name,
        sport: match.sport,
        leaguePath: match.leaguePath || '',
      });
      const r = await fetch(`/api/intel?${qs.toString()}`, { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch {
      // non-fatal
    }
  }
  return null;
}

async function fetchRssText(url, timeoutMs = 7500) {
  if (!isLocalServer()) return null; // Avoid third-party allorigins.win CORS blocks on public HTTPS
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

// Region-aware multi-continent press queries (Europe, LatAm, Middle East/Asia CR7, Africa CAF, USA)
function buildRegionalLineupQuery(match) {
  const lid = String(match.leagueId || '').toLowerCase();
  const h = match.home.name;
  const a = match.away.name;

  if (lid === 'ksa.1' || lid === 'afc.champions' || /al-?nassr|al-?hilal|al-?ittihad/i.test(`${h} ${a}`)) {
    return {
      region: 'Medio Oriente / Asia (Saudi & AFC)',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") (lineup OR "starting XI" OR Ronaldo OR injured OR benched OR alineacion) when:1d`)}&hl=en-US&gl=US&ceid=US:en`,
    };
  }
  if (lid.startsWith('caf.') || lid === 'rsa.1') {
    return {
      region: 'África (CAF / Premier)',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") (lineup OR "starting XI" OR squad OR injured OR CAF) when:1d`)}&hl=en-US&gl=US&ceid=US:en`,
    };
  }
  if (lid === 'jpn.1' || lid === 'chn.1' || lid === 'aus.1' || lid === 'ind.1') {
    return {
      region: 'Asia / Oceanía',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") (lineup OR "starting XI" OR injured OR squad) when:1d`)}&hl=en-US&gl=US&ceid=US:en`,
    };
  }
  if (/^(mex|arg|bra|col|chi|uru|ecu|per|par|bol|crc|esp|conmebol|concacaf)/.test(lid)) {
    return {
      region: 'LatAm / España (TUDN · Récord · Marca · Olé)',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") (alineacion OR "once titular" OR banca OR baja OR lesionado OR descartado) when:1d`)}&hl=es-419&gl=MX&ceid=MX:es-419`,
    };
  }
  if (match.sport === 'soccer') {
    return {
      region: 'Europa (BBC · Sky · L\'Équipe · Gazzetta)',
      url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") ("starting XI" OR "team news" OR lineup OR benched OR ruled out) when:1d`)}&hl=en-GB&gl=GB&ceid=GB:en`,
    };
  }
  // USA Sports (NBA, NCAAB, NCAAW, NFL, NCAAF, NHL, MLB)
  return {
    region: 'USA Beat Reporters (ESPN · Shams · Schefter)',
    url: `https://news.google.com/rss/search?q=${encodeURIComponent(`("${h}" OR "${a}") ("starting lineup" OR "ruled out" OR "will start" OR "starting goalie" OR inactive) when:1d`)}&hl=en-US&gl=US&ceid=US:en`,
  };
}

function parseLineupScoopFromRss(xmlStr, homeName, awayName) {
  if (!xmlStr) return null;
  try {
    const doc = new DOMParser().parseFromString(xmlStr, 'text/xml');
    const items = Array.from(doc.querySelectorAll('item')).slice(0, 6);
    const hLow = normalizeSearchText(homeName);
    const aLow = normalizeSearchText(awayName);

    for (const it of items) {
      const title = it.querySelector('title')?.textContent?.trim() || '';
      const source = it.querySelector('source')?.textContent?.trim() || 'Prensa Oficial';
      const pubDate = it.querySelector('pubDate')?.textContent?.trim() || '';
      const tNorm = normalizeSearchText(title);
      if (!tNorm.includes(hLow.split(' ')[0]) && !tNorm.includes(aLow.split(' ')[0])) continue;

      const isUrgentOut = /\b(ruled out|out for|benched|suplente|banca|descartado|no juega|will not play|scratched|inactive|lesionado|rotacion)\b/i.test(tNorm);
      const isLineupNews = /\b(starting xi|lineup|alineacion|once titular|starting goalie|will start|titular)\b/i.test(tNorm);
      if (isUrgentOut || isLineupNews) {
        return {
          title,
          source,
          isUrgentOut,
          ageMin: pubDate ? Math.max(0, Math.round((Date.now() - new Date(pubDate).getTime()) / 60000)) : null,
        };
      }
    }
  } catch {
    // Non-fatal
  }
  return null;
}

/**
 * Inspects a single imminent match for confirmed official lineups & star scratches.
 */
async function inspectMatchLineup(match) {
  const cached = lineupCheckCache.get(match.uid);
  if (cached && Date.now() - cached.ts < 4.5 * 60 * 1000) {
    return cached.data;
  }

  const summaryPath = match.leaguePath === 'soccer/all' ? 'soccer/eng.1' : match.leaguePath;
  const regInfo = buildRegionalLineupQuery(match);

  const [summary, rssXml, warmupIntel] = await Promise.all([
    fetchJsonSmart(`${ESPN_SITE}/${summaryPath}/summary?event=${match.espnEventId}`).catch(() => null),
    fetchRssText(regInfo.url).catch(() => null),
    fetchWarmupIntelSmart(match).catch(() => null),
  ]);

  let homeFormation = '';
  let awayFormation = '';
  let homeStarters = [];
  let awayStarters = [];
  let homeBench = [];
  let awayBench = [];

  for (const rb of summary?.rosters || []) {
    const tid = String(rb.team?.id || '');
    const isHome = tid === String(match.home.id);
    const isAway = tid === String(match.away.id);
    if (!isHome && !isAway) continue;

    const starters = [];
    const bench = [];
    for (const p of rb.roster || []) {
      const nm = p.athlete?.displayName || p.athlete?.shortName || '';
      if (!nm) continue;
      if (p.starter) starters.push({ name: nm, pos: p.position?.abbreviation || '' });
      else bench.push({ name: nm, pos: p.position?.abbreviation || '' });
    }
    if (isHome) {
      homeFormation = rb.formation || '';
      homeStarters = starters;
      homeBench = bench;
    } else {
      awayFormation = rb.formation || '';
      awayStarters = starters;
      awayBench = bench;
    }
  }

  // Also capture late-breaking official scratches from summary.injuries!
  const lateOutHome = [];
  const lateOutAway = [];
  for (const ib of summary?.injuries || []) {
    const tid = String(ib.team?.id || '');
    const outNames = (ib.injuries || [])
      .filter((x) => /out|injured|suspended|inactive|scratched/i.test(x.status || ''))
      .map((x) => x.athlete?.displayName || '')
      .filter(Boolean);
    if (tid === String(match.home.id)) lateOutHome.push(...outNames);
    else if (tid === String(match.away.id)) lateOutAway.push(...outNames);
  }

  // Also pull team season leaders directly from ESPN summary.leaders so Soccer/NFL/NBA stars are caught even before deep modal!
  const extraHomeLeaders = [];
  const extraAwayLeaders = [];
  for (const lb of summary?.leaders || []) {
    const tid = String(lb.team?.id || '');
    const names = (lb.leaders || [])
      .slice(0, 4)
      .map((c) => normalizeSearchText(c.leaders?.[0]?.athlete?.displayName || ''))
      .filter((n) => n.length >= 4);
    if (tid === String(match.home.id)) extraHomeLeaders.push(...names);
    else if (tid === String(match.away.id)) extraAwayLeaders.push(...names);
  }

  // Check if any known star leader was unexpectedly benched!
  const findBenchedStars = (leaderNames, starters, bench) => {
    if (!starters.length || !leaderNames?.length) return [];
    const starterNorms = starters.map((s) => normalizeSearchText(s.name));
    const benchNorms = bench.map((b) => ({ norm: normalizeSearchText(b.name), raw: b.name, pos: b.pos }));
    const missing = [];
    const seen = new Set();
    for (const rawLn of leaderNames) {
      const ln = normalizeSearchText(rawLn);
      if (!ln || ln.length < 4) continue;
      const lastTok = ln.split(' ').slice(-1)[0];
      const isStarting = starterNorms.some((sn) => sn.includes(ln) || ln.includes(sn) || (lastTok.length >= 5 && sn.includes(lastTok)));
      const benchHit = benchNorms.find((bn) => bn.norm.includes(ln) || ln.includes(bn.norm) || (lastTok.length >= 5 && bn.norm.includes(lastTok)));
      if (!isStarting && benchHit && !seen.has(benchHit.raw)) {
        seen.add(benchHit.raw);
        missing.push(benchHit.raw);
      }
    }
    return missing;
  };

  const benchedHomeStars = findBenchedStars([...(match.home.leaderNames || []), ...extraHomeLeaders], homeStarters, homeBench);
  const benchedAwayStars = findBenchedStars([...(match.away.leaderNames || []), ...extraAwayLeaders], awayStarters, awayBench);
  const rssScoop = parseLineupScoopFromRss(rssXml, match.home.name, match.away.name);
  const intelTop = warmupIntel?.items?.[0] || null;
  const scoop =
    rssScoop ||
    (intelTop
      ? {
          title: intelTop.title,
          source: intelTop.source,
          isUrgentOut: intelTop.kind === 'missing_warmup',
          kind: intelTop.kind,
          ageMin: intelTop.ageMin,
        }
      : null);

  const hasOfficialXI = homeStarters.length >= 5 || awayStarters.length >= 5;
  const favIsHome = match.analysis?.favSide === 'home';
  const favBenched = favIsHome ? benchedHomeStars : benchedAwayStars;
  const dogBenched = favIsHome ? benchedAwayStars : benchedHomeStars;

  let status = 'waiting';
  let badgeText = '⏳ Esperando XI oficial';
  let tone = 'wait';
  let detail = `Monitoreando cada 5 min (${regInfo.region}) — los clubes confirman 45–60 min antes.`;

  if (favBenched.length) {
    status = 'star_benched';
    badgeText = `🚨 TITULAR EN BANCA (${favBenched[0]})`;
    tone = 'danger';
    detail = `XI OFICIAL CONFIRMADO: ${favBenched.join(', ')} (${favIsHome ? match.home.name : match.away.name}) inicia en la BANCA — impacto recalculado (-4% a -7% en victoria/goles).`;
  } else if (dogBenched.length) {
    status = 'dog_star_benched';
    badgeText = `✅ XI Oficial · Rival sin ${dogBenched[0]} (Banca)`;
    tone = 'ok';
    detail = `XI OFICIAL CONFIRMADO: ${dogBenched.join(', ')} (${favIsHome ? match.away.name : match.home.name}) sorpresivamente en la BANCA — refuerza al favorito.`;
  } else if (hasOfficialXI) {
    status = 'confirmed_full';
    const formTag = homeFormation || awayFormation ? ` (${homeFormation || '?'} vs ${awayFormation || '?'})` : '';
    badgeText = `✅ Titulares Confirmados${formTag}`;
    tone = 'ok';
    detail = `Alineaciones oficiales verificadas (${homeStarters.length} vs ${awayStarters.length} titulares)${lateOutHome.length + lateOutAway.length ? ` · Bajas confirmadas: ${lateOutHome.length + lateOutAway.length}` : ''}.`;
  } else if (scoop) {
    status = 'press_leak';
    badgeText = scoop.isUrgentOut ? `🚨 Prensa: Baja/Banca (${scoop.source})` : `📰 Pre-XI Prensa (${scoop.source})`;
    tone = scoop.isUrgentOut ? 'warn' : 'info';
    detail = `${scoop.title} (${scoop.source}${scoop.ageMin !== null ? ` · hace ${scoop.ageMin}m` : ''})`;
  }

  const data = {
    checkedAt: Date.now(),
    region: regInfo.region,
    status,
    badgeText,
    tone,
    detail,
    homeFormation,
    awayFormation,
    homeStarters,
    awayStarters,
    benchedHomeStars,
    benchedAwayStars,
    lateOutHome,
    lateOutAway,
    scoop,
  };

  lineupCheckCache.set(match.uid, { ts: Date.now(), data });
  return data;
}

/**
 * Runs a fast 5-minute sweep across ALL imminent matches (starting within <= 90 min, any continent/sport).
 * Returns summary + urgent alerts triggered.
 */
export async function runFiveMinuteLineupSweep(matches, onProgress = () => {}) {
  const now = Date.now();
  const imminent = (matches || [])
    .filter((m) => {
      if (m.sport === 'tennis' || m.sport === 'ufc' || m.state === 'post') return false;
      const koMs = m.dateISO ? new Date(m.dateISO).getTime() : 0;
      const minsToKo = (koMs - now) / 60000;
      // Check matches kicking off in the next 95 minutes OR live matches not yet lineup-checked
      return (m.state === 'pre' && minsToKo >= -5 && minsToKo <= 95) || (m.state === 'in' && !m.lineupIntel);
    })
    .sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO))
    .slice(0, 16);

  if (!imminent.length) {
    return { checked: 0, confirmed: 0, alerts: [], checkedAt: new Date() };
  }

  onProgress(`🔍 Checando alineaciones oficiales en ${imminent.length} partidos próximos (≤90 min)...`);

  let confirmed = 0;
  const urgentAlerts = [];

  await Promise.allSettled(
    imminent.map(async (m) => {
      const info = await inspectMatchLineup(m);
      m.lineupIntel = info;
      if (info.status === 'confirmed_full' || info.status === 'star_benched') confirmed++;

      if (m.analysis && !m._lineupAdjusted) {
        if (info.status === 'star_benched') {
          m._lineupAdjusted = true;
          const adjP = bayesianLogitFuse([{ prob: m.analysis.probPct / 100, weight: 1.0 }], -0.26) * 100;
          m.analysis.probPct = +Math.max(50, Math.min(94.8, adjP)).toFixed(1);
          m.analysis.tier = getTier(m.analysis.probPct);
          m.analysis.ev = computeEVandKelly(m.analysis.probPct, m.analysis.estOdds, APP_CONFIG.defaultBankroll);
          m.analysis.risks.unshift(`🚨 ALINEACIÓN: ${info.detail}`);
          urgentAlerts.push({
            title: `🚨 Estrella en Banca (${m.home.name} vs ${m.away.name})`,
            body: info.detail,
          });
        } else if (info.status === 'confirmed_full') {
          m._lineupAdjusted = true;
          m.analysis.confidencePct = Math.min(99, m.analysis.confidencePct + 4);
          m.analysis.reasons.unshift(`✅ ${info.badgeText}: alineación titular oficial verificada`);
        } else if (info.status === 'press_leak' && info.scoop?.isUrgentOut) {
          m._lineupAdjusted = true;
          m.analysis.risks.unshift(`📰 ${info.detail}`);
          urgentAlerts.push({
            title: `📰 Alerta Prensa Pre-Partido (${m.home.name} vs ${m.away.name})`,
            body: info.detail,
          });
        }
      }
    })
  );

  return {
    checked: imminent.length,
    confirmed,
    alerts: urgentAlerts,
    checkedAt: new Date(),
  };
}
