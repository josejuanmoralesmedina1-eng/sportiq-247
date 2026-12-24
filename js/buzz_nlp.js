// SportIQ 24/7 v24 — Deep Bilingual Sports Commentary & News NLP Scanner (ES + EN)
// • Uses server-side /api/buzz proxy on Vercel (zero CORS blocks!) + official ESPN News across ALL 14 sports
// • Negation-aware comprehension ("sin lesiones" / "not injured" / "cleared to play" won't false-trigger penalties!)
// • Scans headlines, article descriptions, forum bodies, and flairs for injuries, rest, weather, motivation,
//   coaching drama, tactical mismatches, lineup confirmations, and hot/cold streaks.

import { normalizeSearchText } from './math.js';

const SPORT_SUBREDDITS = {
  nba: ['nba', 'sportsbook'],
  euroleague: ['Euroleague'],
  ncaab: ['CollegeBasketball'],
  ncaaw: ['NCAAW'],
  nfl: ['nfl', 'sportsbook'],
  ncaaf: ['CFB'],
  nhl: ['hockey'],
  soccer: ['soccer', 'LigaMX'],
  tennis: ['tennis'],
  mlb: ['baseball'],
  ufc: ['MMA'],
  rugby: ['rugbyunion'],
  volleyball: ['volleyball'],
  lacrosse: ['lacrosse'],
};

const SPORT_ESPN_NEWS = {
  nba: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=30',
  euroleague: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=15',
  ncaab: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/news?limit=30',
  ncaaw: 'https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/news?limit=20',
  nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=30',
  ncaaf: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/news?limit=30',
  nhl: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/news?limit=25',
  soccer: 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/news?limit=40',
  tennis: 'https://site.api.espn.com/apis/site/v2/sports/tennis/atp/news?limit=20',
  mlb: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/news?limit=25',
  ufc: 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/news?limit=25',
  rugby: null,
  volleyball: 'https://site.api.espn.com/apis/site/v2/sports/volleyball/womens-college-volleyball/news?limit=15',
  lacrosse: 'https://site.api.espn.com/apis/site/v2/sports/lacrosse/pll/news?limit=15',
};

// Negation guard: detects phrases that CANCEL an injury/negative alert ("not injured", "sin bajas", "no longer out")
const NEGATION_CLEAR_RE = /\b(not injured|no longer (out|doubtful|questionable|injured)|sin lesiones|sin bajas|ya recuperado|fully healthy|100% healthy|cleared to play|will play tonight|va de titular|alta medica)\b/i;

const NEGATIVE_SIGNALS = [
  { re: /\b(ruled out|out for|will not play|sidelined|torn|fracture|concussion|surgery|dnp|late scratch|lesionado|descartado|baja confirmada|fuera de convocatoria|suspendido|expulsado)\b/i, tag: '🏥 Baja confirmada', weight: -0.036, cancellable: true },
  { re: /\b(questionable|doubtful|game-time decision|gtd|soreness|hamstring|ankle|knee|calf|shoulder|illness|flu|molestia|duda|tocado|sobrecarga)\b/i, tag: '⚠️ Duda física', weight: -0.019, cancellable: true },
  { re: /\b(tired|fatigued|gassed|exhausted|heavy legs|back-to-back|travel fatigue|jet lag|short rest|cansado|fatiga|desgaste|viaje largo|pocas horas de descanso)\b/i, tag: '🔋 Fatiga / Desgaste', weight: -0.024 },
  { re: /\b(resting|load management|rotated|bench|backup goalie|backup qb|second string|suplentes|rotacion|descanso|alterno|dosificar)\b/i, tag: '🔄 Rotación / Suplentes', weight: -0.025 },
  { re: /\b(upset|trap game|struggling|slump|losing streak|collapse|crisis|drama|locker room|fired|hot seat|cold shooting|turnover|trampa|sorpresa|mala racha|vestidor roto|despedido)\b/i, tag: '🚩 Alerta / Crisis', weight: -0.020 },
  { re: /\b(nothing to play for|already eliminated|already clinched|tanking|opt-out|opt out|transfer portal|ya eliminado|sin nada en juego)\b/i, tag: '📉 Baja motivación', weight: -0.028 },
];

const POSITIVE_SIGNALS = [
  { re: /\b(returning|cleared to play|will play|healthy|full strength|back in lineup|expected to start|recuperado|titular confirmado|regresa|plantel completo|alta medica)\b/i, tag: '✅ Regreso / Titular', weight: 0.024 },
  { re: /\b(dominant|hot streak|winning streak|on fire|unstoppable|blowout|statement win|must-win|revenge game|imparable|racha positiva|goleada|motivacion maxima|final adelantada)\b/i, tag: '🔥 Momento fuerte', weight: 0.018 },
];

const feedCache = new Map();
const CACHE_TTL_MS = 8 * 60 * 1000;

async function fetchJsonSafe(url, timeoutMs = 7000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    clearTimeout(t);
    return null;
  }
}

export async function fetchSportBuzzFeed(sport) {
  const key = String(sport || 'nba').toLowerCase();
  const cached = feedCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.items;

  const items = [];
  const espnUrl = SPORT_ESPN_NEWS[key];
  const subs = SPORT_SUBREDDITS[key] || ['sportsbook'];
  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const isHttpsVercel = location.protocol === 'https:' && !isLocal;

  const promises = [];
  if (espnUrl) {
    const fetchUrl = isHttpsVercel && !location.hostname.endsWith('netlify.app')
      ? `/api/espn?soft=1&url=${encodeURIComponent(espnUrl)}`
      : espnUrl;
    promises.push(
      fetchJsonSafe(fetchUrl).then((d) => {
        for (const art of d?.articles || []) {
          const text = `${art.headline || ''} ${art.description || ''} ${(art.categories || []).map((c) => c.description || '').join(' ')}`.trim();
          if (!text) continue;
          items.push({
            source: 'Prensa Deportiva',
            title: art.headline || text.slice(0, 96),
            text,
            url: art.links?.web?.href || '',
            published: art.published || '',
          });
        }
      })
    );
  }

  for (const sub of subs.slice(0, 2)) {
    const url = isHttpsVercel
      ? `/api/buzz?sub=${encodeURIComponent(sub)}`
      : isLocal
      ? `/api/proxy?url=${encodeURIComponent(`https://www.reddit.com/r/${sub}/hot.json?limit=25`)}`
      : null; // Avoid direct browser CORS error on static hosts without proxy
    if (!url) continue;

    promises.push(
      fetchJsonSafe(url).then((d) => {
        if (Array.isArray(d?.posts)) {
          for (const p of d.posts) items.push(p);
        } else if (Array.isArray(d?.data?.children)) {
          for (const ch of d.data.children) {
            const p = ch?.data;
            if (!p?.title) continue;
            items.push({
              source: `Comunidad r/${sub}`,
              title: p.title,
              text: `${p.title} ${(p.selftext || '').slice(0, 360)}`,
              url: p.permalink ? `https://www.reddit.com${p.permalink}` : '',
              score: p.score || 0,
              comments: p.num_comments || 0,
            });
          }
        }
      })
    );
  }

  await Promise.allSettled(promises);
  feedCache.set(key, { ts: Date.now(), items });
  return items;
}

function teamTokens(teamName, fullName = '') {
  const norm = normalizeSearchText(`${teamName || ''} ${fullName || ''}`);
  const stop = new Set(['club', 'real', 'city', 'united', 'state', 'sport', 'team', 'athletic', 'deportivo', 'atletico', 'football', 'basketball', 'rugby']);
  const parts = Array.from(new Set(norm.split(/\s+/).filter((w) => w.length >= 4 && !stop.has(w))));
  return parts.length ? parts : [normalizeSearchText(teamName || '')].filter(Boolean);
}

export async function analyzeMatchBuzzNLP(match) {
  if (!match || !match.analysis) {
    return { checked: false, posts: [], negativeFlags: [], positiveFlags: [], favSentimentDelta: 0, summary: 'Sin análisis' };
  }
  const items = await fetchSportBuzzFeed(match.sport);
  const favIsHome = match.analysis.favSide === 'home';
  const favObj = favIsHome ? match.home : match.away;
  const dogObj = favIsHome ? match.away : match.home;
  const favName = match.analysis.favName || favObj?.name || '';
  const dogName = match.analysis.dogName || dogObj?.name || '';

  const favToks = teamTokens(favName, favObj?.fullName);
  const dogToks = teamTokens(dogName, dogObj?.fullName);

  const matchedPosts = [];
  const negativeFlags = [];
  const positiveFlags = [];
  let favDelta = 0;

  for (const it of items) {
    const normTxt = normalizeSearchText(it.text);
    const mentionsFav = favToks.some((t) => normTxt.includes(t));
    const mentionsDog = dogToks.some((t) => normTxt.includes(t));
    if (!mentionsFav && !mentionsDog) continue;

    const hasNegationClear = NEGATION_CLEAR_RE.test(it.text);
    const tags = [];
    let score = 0;

    for (const sig of NEGATIVE_SIGNALS) {
      if (sig.re.test(it.text)) {
        if (sig.cancellable && hasNegationClear) continue; // Smart negation comprehension!
        tags.push(sig.tag);
        score += sig.weight;
      }
    }
    for (const sig of POSITIVE_SIGNALS) {
      if (sig.re.test(it.text)) {
        tags.push(sig.tag);
        score += sig.weight;
      }
    }

    // Engagement boost for widely discussed threads
    const hypeBoost = (it.comments || 0) >= 80 ? 1.25 : 1.0;
    score *= hypeBoost;

    if (mentionsFav && !mentionsDog) {
      favDelta += score;
      if (score < 0 && tags[0]) negativeFlags.push(`${favName}: ${tags[0]} ("${it.title.slice(0, 72)}")`);
      else if (score > 0 && tags[0]) positiveFlags.push(`${favName}: ${tags[0]} ("${it.title.slice(0, 72)}")`);
    } else if (mentionsDog && !mentionsFav) {
      favDelta -= score * 0.72;
      if (score > 0 && tags[0]) negativeFlags.push(`Rival ${dogName}: ${tags[0]} ("${it.title.slice(0, 72)}")`);
      else if (score < 0 && tags[0]) positiveFlags.push(`Rival ${dogName}: ${tags[0]} ("${it.title.slice(0, 72)}")`);
    } else {
      favDelta += score * 0.4;
    }

    matchedPosts.push({
      ...it,
      side: mentionsFav && mentionsDog ? 'Ambos' : mentionsFav ? favName : dogName,
      tags,
      sentiment: score < 0 ? 'neg' : score > 0 ? 'pos' : 'neu',
    });
  }

  favDelta = +Math.max(-0.085, Math.min(0.065, favDelta)).toFixed(3);
  const summary = !matchedPosts.length
    ? `Sin alertas críticas en prensa o comunidad (${items.length} fuentes revisadas)`
    : `${matchedPosts.length} reporte(s) leídos · ${negativeFlags.length} alerta(s) · ${positiveFlags.length} señal(es) positivas`;

  return {
    checked: true,
    totalScanned: items.length,
    posts: matchedPosts.slice(0, 10),
    negativeFlags: negativeFlags.slice(0, 5),
    positiveFlags: positiveFlags.slice(0, 5),
    favSentimentDelta: favDelta,
    summary,
  };
}
