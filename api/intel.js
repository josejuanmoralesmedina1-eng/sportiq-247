// SportIQ 24/7 v28 — Free Pre-Match "Paparazzi / Tunnel / Warmup / Beat-Reporter" Aggregator (Vercel Serverless)
// Zero browser CORS! Combines:
//  1) Google News RSS (EN + ES, last 24h) targeting tunnel arrivals, shootaround/warmups, late scratches & callups
//  2) Reddit Live Sport Subreddit Search (last 24h, newest) where fans & beat reporters repost tunnel/warmup clips
//  3) ESPN Official League News Feed (same-day injury/transaction/lineup dispatches)

const SPORT_SUB = {
  nba: 'nba',
  euroleague: 'Euroleague',
  ncaab: 'CollegeBasketball',
  ncaaw: 'NCAAW',
  nfl: 'nfl',
  ncaaf: 'CFB',
  nhl: 'hockey',
  soccer: 'soccer',
  mlb: 'baseball',
  tennis: 'tennis',
  ufc: 'MMA',
  rugby: 'rugbyunion',
  volleyball: 'volleyball',
  lacrosse: 'lacrosse',
};

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifySignal(textNorm) {
  // Priority 1: Missing / Not seen at warmups / Ruled out / Benched / Did not travel
  if (
    /\b(not seen|absent from|missed shootaround|did not travel|ruled out|will not play|out tonight|out vs|scratched|inactive|downgraded to out|benched|suplente|no viajo|no calento|descartado|baja de ultima hora|no jugara|fuera por lesion)\b/i.test(
      textNorm
    )
  ) {
    return {
      kind: 'missing_warmup',
      icon: '🚨',
      badge: 'NO visto / Baja / Descartado',
      tone: 'danger',
      impact: -1,
    };
  }
  // Priority 2: New face / Callup / G-League / Reserve promoted to starter
  if (
    /\b(recalled|called up|g league|g-league|starting in place|promoted to|signed to|10-day|two-way|cantera|filial|subido|reemplazara|debuta|entra en lugar|toma el lugar)\b/i.test(
      textNorm
    )
  ) {
    return {
      kind: 'new_face_callup',
      icon: '🆕',
      badge: 'Suplente nuevo / Reemplazo',
      tone: 'warn',
      impact: 0,
    };
  }
  // Priority 3: Seen warming up / Arrived at tunnel / Cleared to play
  if (
    /\b(warming up|warmups|shootaround|arrived at|tunnel|on the court|on the pitch|will play|available to play|cleared to play|expected to play|upgraded to available|will start|calentando|llego al estadio|visto en cancha|titular confirmado|si juega)\b/i.test(
      textNorm
    )
  ) {
    return {
      kind: 'seen_warmup',
      icon: '🟢',
      badge: 'Visto en cancha / Activo',
      tone: 'ok',
      impact: 1,
    };
  }
  // Priority 4: General pre-match lineup / injury beat report
  if (/\b(starting xi|starting lineup|lineup|alineacion|once titular|injury report|questionable|probable|game-time decision|gtd|doubtful|duda|reporte medico)\b/i.test(textNorm)) {
    return {
      kind: 'lineup_report',
      icon: '📋',
      badge: 'Reporte prensa / Pre-XI',
      tone: 'info',
      impact: 0,
    };
  }
  return null;
}

function teamTokens(name) {
  const STOP = new Set(['fc', 'sc', 'cf', 'cd', 'ac', 'as', 'real', 'club', 'city', 'united', 'sporting', 'atletico', 'deportivo', 'state', 'st', 'the', 'los', 'las', 'san', 'new', 'de', 'del', 'la', 'el']);
  return norm(name)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

function matchTeamSide(textNorm, homeTokens, awayTokens) {
  const hHit = homeTokens.some((t) => textNorm.includes(t));
  const aHit = awayTokens.some((t) => textNorm.includes(t));
  if (hHit && aHit) return 'both';
  if (!hHit && !aHit) return null;

  // Filter out unrelated past-opponent headlines like "LeBron ruled out for Sixers against Rockets"
  // or "Pelicans' Zion ruled out vs. Thunder" where our team ONLY appears as the opponent AFTER vs/against!
  const vsMatch = textNorm.match(/\b(?:vs\.?|versus|against|contra|ante)\b/);
  if (vsMatch && typeof vsMatch.index === 'number') {
    const before = textNorm.slice(0, vsMatch.index);
    const after = textNorm.slice(vsMatch.index + vsMatch[0].length);
    const hBefore = homeTokens.some((t) => before.includes(t));
    const aBefore = awayTokens.some((t) => before.includes(t));
    const hAfter = homeTokens.some((t) => after.includes(t));
    const aAfter = awayTokens.some((t) => after.includes(t));
    if (hHit && !hBefore && hAfter) return null;
    if (aHit && !aBefore && aAfter) return null;
  }

  if (hHit) return 'home';
  if (aHit) return 'away';
  return null;
}

async function fetchWithTimeout(url, headers = {}, ms = 4800) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    return r;
  } finally {
    clearTimeout(t);
  }
}

function parseRssItems(xmlText, defaultSource) {
  const out = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(xmlText)) !== null && out.length < 18) {
    const block = m[1];
    const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const source = decodeXmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i) || [])[1] || '') || defaultSource;
    const pubDate = decodeXmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
    const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '');
    if (title) out.push({ title, source, pubDate, link });
  }
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=120');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, items: [] });
  }

  const home = String(req.query?.home || '').trim().slice(0, 60);
  const away = String(req.query?.away || '').trim().slice(0, 60);
  const sport = String(req.query?.sport || 'nba').trim().toLowerCase();
  const leaguePath = String(req.query?.leaguePath || '').trim().replace(/[^a-z0-9/._-]/gi, '');

  if (!home || !away) {
    return res.status(400).json({ ok: false, items: [] });
  }

  const homeTokens = teamTokens(home);
  const awayTokens = teamTokens(away);
  const sub = SPORT_SUB[sport] || 'sportsbook';

  const qEn = `("${home}" OR "${away}") ("warming up" OR shootaround OR tunnel OR "not seen" OR "did not travel" OR "ruled out" OR "starting in place" OR recalled OR "starting XI" OR "game-time decision" OR inactive) when:2d`;
  const qEs = `("${home}" OR "${away}") (calentamiento OR alineacion OR "no viajo" OR descartado OR lesionado OR suplente OR titular OR cantera) when:2d`;

  const rssEnUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(qEn)}&hl=en-US&gl=US&ceid=US:en`;
  const rssEsUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(qEs)}&hl=es-419&gl=MX&ceid=MX:es-419`;
  const redditUrl = `https://www.reddit.com/r/${encodeURIComponent(sub)}/search.json?q=${encodeURIComponent(`${home} OR ${away}`)}&restrict_sr=1&sort=new&t=day&limit=16`;
  const espnNewsUrl = leaguePath && !leaguePath.includes('euroleague') && !leaguePath.includes('all')
    ? `https://site.api.espn.com/apis/site/v2/sports/${leaguePath}/news?limit=25`
    : null;

  const ua = 'Mozilla/5.0 (compatible; SportIQ-Intel/28.0)';
  const [rssEnRes, rssEsRes, redditRes, espnRes] = await Promise.allSettled([
    fetchWithTimeout(rssEnUrl, { 'User-Agent': ua }, 4800).then((r) => (r.ok ? r.text() : '')),
    fetchWithTimeout(rssEsUrl, { 'User-Agent': ua }, 4800).then((r) => (r.ok ? r.text() : '')),
    fetchWithTimeout(redditUrl, { 'User-Agent': 'SportIQ-Intel/28.0 (warmup tracker)', Accept: 'application/json' }, 4800).then((r) => (r.ok ? r.json() : null)),
    espnNewsUrl ? fetchWithTimeout(espnNewsUrl, { 'User-Agent': ua, Accept: 'application/json' }, 4500).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null),
  ]);

  const rawSignals = [];
  const seenTitles = new Set();

  const pushItem = ({ title, source, pubDate, link, channel }) => {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle || cleanTitle.length < 12) return;
    const tNorm = norm(cleanTitle);
    const dedupeKey = tNorm.slice(0, 68);
    if (seenTitles.has(dedupeKey)) return;

    const side = matchTeamSide(tNorm, homeTokens, awayTokens);
    if (!side) return;

    const cls = classifySignal(tNorm);
    if (!cls) return;

    seenTitles.add(dedupeKey);
    const ts = pubDate ? new Date(pubDate).getTime() : Date.now();
    const ageMin = Number.isFinite(ts) ? Math.max(0, Math.round((Date.now() - ts) / 60000)) : null;
    if (ageMin !== null && ageMin > 2880) return; // Keep strictly <= 48h fresh

    rawSignals.push({
      title: cleanTitle.slice(0, 210),
      source: String(source || channel).slice(0, 48),
      channel,
      side,
      teamLabel: side === 'home' ? home : side === 'away' ? away : `${home} / ${away}`,
      ageMin,
      link: link || '',
      ...cls,
    });
  };

  if (rssEnRes.status === 'fulfilled' && rssEnRes.value) {
    for (const it of parseRssItems(rssEnRes.value, 'Prensa Estadio')) {
      pushItem({ ...it, channel: 'Prensa / Calentamiento' });
    }
  }
  if (rssEsRes.status === 'fulfilled' && rssEsRes.value) {
    for (const it of parseRssItems(rssEsRes.value, 'Prensa LatAm/ES')) {
      pushItem({ ...it, channel: 'Prensa ES / Cancha' });
    }
  }
  if (redditRes.status === 'fulfilled' && redditRes.value?.data?.children) {
    for (const ch of redditRes.value.data.children) {
      const p = ch?.data;
      if (!p?.title) continue;
      pushItem({
        title: p.title,
        source: `r/${sub} (Reportes en vivo)`,
        pubDate: p.created_utc ? new Date(p.created_utc * 1000).toISOString() : '',
        link: p.permalink ? `https://www.reddit.com${p.permalink}` : '',
        channel: 'Reportes Estadio / Redes',
      });
    }
  }
  if (espnRes.status === 'fulfilled' && espnRes.value?.articles) {
    for (const a of espnRes.value.articles) {
      pushItem({
        title: `${a.headline || ''}${a.description ? ` — ${a.description}` : ''}`,
        source: 'ESPN Oficial',
        pubDate: a.published || '',
        link: a.links?.web?.href || '',
        channel: 'Despacho Oficial',
      });
    }
  }

  // Sort: urgent missing/callup first, then newest!
  const prio = { missing_warmup: 0, new_face_callup: 1, seen_warmup: 2, lineup_report: 3 };
  rawSignals.sort((a, b) => (prio[a.kind] ?? 9) - (prio[b.kind] ?? 9) || (a.ageMin ?? 9999) - (b.ageMin ?? 9999));

  const items = rawSignals.slice(0, 14);
  const counts = {
    seen: items.filter((x) => x.kind === 'seen_warmup').length,
    missing: items.filter((x) => x.kind === 'missing_warmup').length,
    callups: items.filter((x) => x.kind === 'new_face_callup').length,
    reports: items.filter((x) => x.kind === 'lineup_report').length,
  };

  return res.status(200).json({
    ok: true,
    total: items.length,
    counts,
    items,
  });
};
