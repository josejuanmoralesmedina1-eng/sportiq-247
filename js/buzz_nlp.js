// SportIQ 24/7 v20 — Escáner Real NLP de Prensa, Comentaristas y Foros (ESPN News + Reddit)
// • Lee noticias y discusiones reales por deporte buscando menciones concretas de equipos/jugadores:
//   cansancio/fatiga, lesiones/dudas, rotación/descanso, crisis/vestidor, sorpresas/trampas y racha positiva.
// • Alimenta directamente a la IA-7 (Prensa & Foros NLP) y a IA-10 (El Décimo Hombre).
// • 100% honesto: si no hay menciones reales, reporta 0 menciones (jamás inventa comentarios).

import { normalizeSearchText } from './math.js';

const SPORT_SUBREDDITS = {
  nba: 'nba',
  ncaab: 'CollegeBasketball',
  ncaaw: 'NCAAW',
  nfl: 'nfl',
  ncaaf: 'CFB',
  nhl: 'hockey',
  soccer: 'soccer',
  tennis: 'tennis',
  mlb: 'baseball',
  ufc: 'MMA',
};

const SPORT_ESPN_NEWS = {
  nba: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=25',
  ncaab: 'https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/news?limit=25',
  nfl: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=25',
  ncaaf: 'https://site.api.espn.com/apis/site/v2/sports/football/college-football/news?limit=25',
  nhl: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/news?limit=25',
  soccer: 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/news?limit=30',
  tennis: 'https://site.api.espn.com/apis/site/v2/sports/tennis/atp/news?limit=20',
  mlb: 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/news?limit=20',
  ufc: 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/news?limit=20',
};

const NEGATIVE_SIGNALS = [
  { re: /\b(ruled out|out for|will not play|sidelined|torn|fracture|concussion|lesionado|descartado|baja confirmada|fuera)\b/i, tag: '🏥 Baja / Lesión', weight: -0.032 },
  { re: /\b(questionable|doubtful|game-time decision|soreness|hamstring|ankle|knee|molestia|duda|tocado)\b/i, tag: '⚠️ Duda física', weight: -0.018 },
  { re: /\b(tired|fatigued|gassed|exhausted|heavy legs|back-to-back|cansado|fatiga|desgaste)\b/i, tag: '🔋 Cansancio / Fatiga', weight: -0.022 },
  { re: /\b(resting|load management|rotated|bench|suplentes|rotacion|descanso)\b/i, tag: '🔄 Rotación / Descanso', weight: -0.02 },
  { re: /\b(upset|trap game|struggling|slump|losing streak|collapse|crisis|drama|locker room|trampa|sorpresa|mala racha)\b/i, tag: '🚩 Alerta / Crisis', weight: -0.018 },
];

const POSITIVE_SIGNALS = [
  { re: /\b(returning|cleared to play|will play|healthy|full strength|recuperado|titular confirmado|regresa)\b/i, tag: '✅ Regreso / Titular', weight: 0.022 },
  { re: /\b(dominant|hot streak|winning streak|on fire|unstoppable|imparable|racha positiva|goleada)\b/i, tag: '🔥 Momento fuerte', weight: 0.016 },
];

const feedCache = new Map(); // sport -> { ts, items }
const CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchJsonSafe(url, timeoutMs = 6500) {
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
  const sub = SPORT_SUBREDDITS[key];
  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';

  const promises = [];
  if (espnUrl) {
    promises.push(
      fetchJsonSafe(espnUrl).then((d) => {
        for (const art of d?.articles || []) {
          const text = `${art.headline || ''} ${art.description || ''}`.trim();
          if (!text) continue;
          items.push({
            source: 'ESPN Prensa',
            title: art.headline || text.slice(0, 90),
            text,
            url: art.links?.web?.href || '',
            published: art.published || '',
          });
        }
      })
    );
  }
  if (sub) {
    const redditRaw = `https://www.reddit.com/r/${sub}/hot.json?limit=25`;
    const redditUrl = isLocal ? `/api/proxy?url=${encodeURIComponent(redditRaw)}` : redditRaw;
    promises.push(
      fetchJsonSafe(redditUrl).then((d) => {
        for (const ch of d?.data?.children || []) {
          const p = ch?.data;
          if (!p?.title) continue;
          items.push({
            source: `Foro r/${sub}`,
            title: p.title,
            text: `${p.title} ${(p.selftext || '').slice(0, 260)}`,
            url: p.permalink ? `https://www.reddit.com${p.permalink}` : '',
            score: p.score || 0,
            comments: p.num_comments || 0,
          });
        }
      })
    );
  }

  await Promise.allSettled(promises);
  feedCache.set(key, { ts: Date.now(), items });
  return items;
}

function teamTokens(teamName) {
  const norm = normalizeSearchText(teamName || '');
  const parts = norm.split(/\s+/).filter((w) => w.length >= 4 && !['club', 'real', 'city', 'united', 'state', 'sport', 'team', 'athletic'].includes(w));
  return parts.length ? parts : [norm].filter(Boolean);
}

export async function analyzeMatchBuzzNLP(match) {
  if (!match || !match.analysis) return { checked: false, posts: [], negativeFlags: [], positiveFlags: [], favSentimentDelta: 0, summary: 'Sin análisis' };
  const items = await fetchSportBuzzFeed(match.sport);
  const favName = match.analysis.favName || '';
  const dogName = match.analysis.dogName || '';
  const favToks = teamTokens(favName);
  const dogToks = teamTokens(dogName);

  const matchedPosts = [];
  const negativeFlags = [];
  const positiveFlags = [];
  let favDelta = 0;

  for (const it of items) {
    const normTxt = normalizeSearchText(it.text);
    const mentionsFav = favToks.some((t) => normTxt.includes(t));
    const mentionsDog = dogToks.some((t) => normTxt.includes(t));
    if (!mentionsFav && !mentionsDog) continue;

    const tags = [];
    let score = 0;
    for (const sig of NEGATIVE_SIGNALS) {
      if (sig.re.test(it.text)) {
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

    // Impact relative to Favorite
    if (mentionsFav && !mentionsDog) {
      favDelta += score;
      if (score < 0) negativeFlags.push(`${favName}: ${tags[0]} ("${it.title.slice(0, 68)}")`);
      else if (score > 0) positiveFlags.push(`${favName}: ${tags[0]} ("${it.title.slice(0, 68)}")`);
    } else if (mentionsDog && !mentionsFav) {
      favDelta -= score * 0.7; // Negative news for underdog helps favorite
      if (score > 0) negativeFlags.push(`Rival ${dogName}: ${tags[0]} ("${it.title.slice(0, 68)}")`);
      else if (score < 0) positiveFlags.push(`Rival ${dogName}: ${tags[0]} ("${it.title.slice(0, 68)}")`);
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

  favDelta = +Math.max(-0.08, Math.min(0.06, favDelta)).toFixed(3);
  const summary = !matchedPosts.length
    ? `0 menciones recientes de ${favName} / ${dogName} en ESPN Prensa y Foros`
    : negativeFlags.length
    ? `${matchedPosts.length} menciones reales (${negativeFlags.length} alerta/s): ${negativeFlags[0]}`
    : positiveFlags.length
    ? `${matchedPosts.length} menciones reales favorables: ${positiveFlags[0]}`
    : `${matchedPosts.length} menciones neutras en prensa/foros (${matchedPosts[0].source})`;

  return {
    checked: true,
    totalScanned: items.length,
    matchedCount: matchedPosts.length,
    favSentimentDelta: favDelta,
    negativeFlags: negativeFlags.slice(0, 6),
    positiveFlags: positiveFlags.slice(0, 6),
    posts: matchedPosts.slice(0, 8),
    summary,
  };
}
