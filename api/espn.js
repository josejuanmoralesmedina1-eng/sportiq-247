// SportIQ 24/7 — Edge-Cached ESPN JSON Proxy Fallback (Vercel Serverless)
// Strictly allowlisted to official ESPN public API hosts only (prevents SSRF).
// Protects users from browser CORS blocks, ISP throttling, and Akamai burst limits.

const ALLOWED_HOSTS = new Set([
  'site.api.espn.com',
  'site.web.api.espn.com',
  'api-web.nhle.com',
]);

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const rawUrl = String(req.query?.url || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ ok: false, error: 'Missing url' });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ ok: false, error: 'Invalid url' });
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return res.status(403).json({ ok: false, error: 'Host not allowed' });
  }

  // Longer edge cache for gamelogs, standings, injuries, depthcharts, rosters & schedules; short cache for live scoreboards
  const isSlowChanging = /gamelog|standings|injuries|schedule|statistics|rankings|depthcharts|roster|news/i.test(parsed.pathname);
  res.setHeader(
    'Cache-Control',
    isSlowChanging
      ? 's-maxage=300, stale-while-revalidate=180'
      : 's-maxage=45, stale-while-revalidate=90'
  );

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 11000);
    const upstream = await fetch(parsed.toString(), {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; SportIQ/25.0)',
      },
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      if (String(req.query?.soft || '') === '1') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).json({ ok: false, upstreamStatus: upstream.status, events: [], categories: [] });
      }
      return res.status(upstream.status).json({ ok: false, status: upstream.status });
    }
    const text = await upstream.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(text);
  } catch {
    return res.status(502).json({ ok: false, error: 'Upstream unavailable' });
  }
};
