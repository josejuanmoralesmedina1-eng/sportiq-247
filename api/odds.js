// SportIQ v23 — Server-Side Dropping Odds History + Shared Cached Multi-Book Aggregator (Vercel)
// • GET /api/odds?uid=<match_uid> -> returns 24/7 Supabase odds_snapshots timeline (Open -> Current)
// • GET /api/odds?mode=sharp&sport=basketball_nba -> if ODDS_API_KEY env var is set on Vercel,
//   serves CDN-cached 40-55 book consensus (s-maxage=180) without exposing any API key to visitors!

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const mode = String(req.query?.mode || 'history');
  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  // 1) Dropping Odds timeline for a specific match UID
  if (mode === 'history') {
    const uid = String(req.query?.uid || '').trim();
    if (!uid) return res.status(400).json({ ok: false, points: [] });
    if (!supabaseUrl || !serviceKey) {
      return res.status(200).json({ ok: false, skipped: true, points: [] });
    }
    try {
      const url = `${supabaseUrl}/rest/v1/odds_snapshots?uid=eq.${encodeURIComponent(uid)}&order=recorded_at.asc&limit=60`;
      const r = await fetch(url, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      });
      if (!r.ok) return res.status(200).json({ ok: false, points: [] });
      const rows = await r.json();
      const points = (rows || [])
        .filter((x) => Number(x.fav_odds) >= 1.01)
        .map((x) => ({
          ts: new Date(x.recorded_at).getTime(),
          odd: Number(x.fav_odds),
          prob: Number(x.fav_prob_pct || 50),
          ou: x.over_under != null ? Number(x.over_under) : null,
          spread: x.spread != null ? Number(x.spread) : null,
        }));
      return res.status(200).json({ ok: true, count: points.length, points });
    } catch {
      return res.status(200).json({ ok: false, points: [] });
    }
  }

  // 2) Optional shared server-side multi-book sharp odds (if owner sets ODDS_API_KEY in Vercel)
  if (mode === 'sharp') {
    const oddsKey = process.env.ODDS_API_KEY || '';
    if (!oddsKey) {
      return res.status(200).json({ ok: false, configured: false, events: [] });
    }
    const sportKey = String(req.query?.sport || 'basketball_nba').replace(/[^a-z0-9_]/gi, '');
    try {
      const apiUrl = `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${encodeURIComponent(oddsKey)}&regions=us,uk,eu,au&markets=h2h,totals,spreads&oddsFormat=decimal`;
      const r = await fetch(apiUrl);
      if (!r.ok) return res.status(200).json({ ok: false, configured: true, status: r.status, events: [] });
      const events = await r.json();
      res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=90');
      return res.status(200).json({ ok: true, configured: true, count: events.length, events });
    } catch {
      return res.status(200).json({ ok: false, configured: true, events: [] });
    }
  }

  return res.status(200).json({ ok: false });
};
