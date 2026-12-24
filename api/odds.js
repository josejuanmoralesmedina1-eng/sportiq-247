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

  // 2) Closing Line Value (CLV) latest pre-match snapshot map across last 90d
  if (mode === 'clv') {
    const sbUrl = supabaseUrl || 'https://nupqrnveczwkqzkgtvyv.supabase.co';
    const sbKey =
      serviceKey ||
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51cHFybnZlY3p3a3F6a2d0dnl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5ODk1MDgsImV4cCI6MjExMzU2NTUwOH0.FLdY16z0wG9qaphyy248jRzSoeRpZ76mD6Vi_lAjg7g';
    try {
      const url = `${sbUrl}/rest/v1/odds_snapshots?select=uid,recorded_at,fav_side,fav_odds,fav_prob_pct,over_under,spread&order=recorded_at.desc&limit=1500`;
      const r = await fetch(url, {
        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
      });
      if (!r.ok) return res.status(200).json({ ok: false, map: {} });
      const rows = await r.json();
      const map = {};
      for (const row of rows || []) {
        if (!row?.uid || map[row.uid]) continue; // desc order -> first hit is latest closing snapshot
        map[row.uid] = {
          closeOdd: Number(row.fav_odds || 0),
          closeProbPct: Number(row.fav_prob_pct || 0),
          closeSide: row.fav_side || '',
          closeOU: row.over_under != null ? Number(row.over_under) : null,
          closeSpread: row.spread != null ? Number(row.spread) : null,
          recordedAt: row.recorded_at,
        };
      }
      res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=90');
      return res.status(200).json({ ok: true, count: Object.keys(map).length, map });
    } catch {
      return res.status(200).json({ ok: false, map: {} });
    }
  }

  // 3) Optional shared server-side multi-book sharp odds (if owner sets ODDS_API_KEY in Vercel)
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
