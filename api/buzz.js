// SportIQ v24 — Server-Side Sports Commentary & Forum Proxy (Reddit + News, Zero Browser CORS!)
// Allows the NLP intelligence engine to read real fan/analyst threads & comments cleanly on Vercel.

const ALLOWED_SUBS = new Set([
  'nba', 'CollegeBasketball', 'NCAAW', 'Euroleague', 'nfl', 'CFB', 'hockey',
  'soccer', 'LigaMX', 'tennis', 'baseball', 'MMA', 'rugbyunion', 'volleyball',
  'lacrosse', 'sportsbook',
]);

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=120');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, posts: [] });
  }

  const sub = String(req.query?.sub || 'nba').trim();
  if (!ALLOWED_SUBS.has(sub)) {
    return res.status(400).json({ ok: false, posts: [] });
  }

  try {
    const r = await fetch(`https://www.reddit.com/r/${encodeURIComponent(sub)}/hot.json?limit=30`, {
      headers: {
        'User-Agent': 'SportIQ-Intel/24.0 (sports analytics aggregator)',
        Accept: 'application/json',
      },
    });
    if (!r.ok) {
      return res.status(200).json({ ok: false, posts: [] });
    }
    const d = await r.json();
    const posts = [];
    for (const ch of d?.data?.children || []) {
      const p = ch?.data;
      if (!p?.title) continue;
      posts.push({
        source: `Foro r/${sub}`,
        title: String(p.title).slice(0, 180),
        text: `${p.title} ${String(p.selftext || '').slice(0, 420)}`,
        url: p.permalink ? `https://www.reddit.com${p.permalink}` : '',
        score: Number(p.score || 0),
        comments: Number(p.num_comments || 0),
        flair: String(p.link_flair_text || '').slice(0, 40),
      });
    }
    return res.status(200).json({ ok: true, count: posts.length, posts });
  } catch {
    return res.status(200).json({ ok: false, posts: [] });
  }
};
