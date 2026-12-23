// SportIQ v24 — Official EuroLeague Basketball Live Feed & Standings Proxy (Vercel Serverless)
// Fetches live/upcoming/recent EuroLeague games + official club records without browser CORS issues.

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const now = new Date();
    // EuroLeague season starts in July/Oct (e.g. Dec 2026 => E2026; Feb 2027 => E2026)
    const seasonYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    const seasonCode = `E${seasonYear}`;

    const [gamesRes, standRes] = await Promise.allSettled([
      fetch(`https://api-live.euroleague.net/v2/competitions/E/seasons/${seasonCode}/games?limit=400`, {
        headers: { Accept: 'application/json' },
      }),
      fetch(`https://api-live.euroleague.net/v2/competitions/E/seasons/${seasonCode}/standings`, {
        headers: { Accept: 'application/json' },
      }),
    ]);

    let rawGames = [];
    if (gamesRes.status === 'fulfilled' && gamesRes.value.ok) {
      const d = await gamesRes.value.json();
      rawGames = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
    }

    // Build club record map from played games + standings if available
    const recordMap = new Map();
    const bump = (code, won) => {
      if (!code) return;
      if (!recordMap.has(code)) recordMap.set(code, { w: 0, l: 0, form: [] });
      const r = recordMap.get(code);
      if (won) r.w++;
      else r.l++;
      r.form.push(won ? 'W' : 'L');
    };

    const sortedByDate = [...rawGames].sort(
      (a, b) => new Date(a.utcDate || a.date || 0) - new Date(b.utcDate || b.date || 0)
    );
    for (const g of sortedByDate) {
      if (!g.played) continue;
      const hs = Number(g.local?.score ?? 0);
      const as = Number(g.road?.score ?? 0);
      if (hs === 0 && as === 0) continue;
      bump(g.local?.club?.code, hs > as);
      bump(g.road?.club?.code, as > hs);
    }

    if (standRes.status === 'fulfilled' && standRes.value.ok) {
      try {
        const sd = await standRes.value.json();
        const groups = sd?.groups || sd?.data || [];
        for (const grp of Array.isArray(groups) ? groups : []) {
          for (const st of grp.standings || grp.teams || []) {
            const code = st.club?.code || st.code;
            if (!code) continue;
            const prev = recordMap.get(code) || { w: 0, l: 0, form: [] };
            recordMap.set(code, {
              w: Number(st.gamesWon ?? prev.w),
              l: Number(st.gamesLost ?? prev.l),
              rank: Number(st.position ?? st.rank ?? 0) || null,
              form: prev.form,
            });
          }
        }
      } catch {
        // Fallback to played-games recordMap
      }
    }

    // Keep games within -24h to +6 days window (live + recent finished + upcoming round)
    const nowMs = now.getTime();
    const minMs = nowMs - 24 * 3600 * 1000;
    const maxMs = nowMs + 6 * 86400 * 1000;

    const games = sortedByDate
      .filter((g) => {
        const ms = new Date(g.utcDate || g.date || 0).getTime();
        return Number.isFinite(ms) && ms >= minMs && ms <= maxMs;
      })
      .map((g) => {
        const hCode = g.local?.club?.code || '';
        const aCode = g.road?.club?.code || '';
        const hRec = recordMap.get(hCode) || { w: 0, l: 0, form: [] };
        const aRec = recordMap.get(aCode) || { w: 0, l: 0, form: [] };
        const hs = Number(g.local?.score ?? 0);
        const as = Number(g.road?.score ?? 0);
        const ms = new Date(g.utcDate || g.date || 0).getTime();
        const isPost = Boolean(g.played);
        const isLive = !isPost && ms <= nowMs && nowMs - ms <= 3 * 3600 * 1000 && (hs > 0 || as > 0 || /live|playing/i.test(String(g.gameStatus || '')));

        return {
          id: String(g.identifier || g.id || g.gameCode),
          gameCode: g.gameCode,
          roundName: g.roundName || `Jornada ${g.round || ''}`,
          utcDate: g.utcDate || g.date,
          state: isPost ? 'post' : isLive ? 'in' : 'pre',
          statusDetail: isPost ? 'Final' : isLive ? 'En Vivo' : g.roundName || 'Programado',
          venueName: g.venue?.name || 'Pabellón Euroliga',
          venueCity: g.venue?.address || '',
          referees: [g.referee1?.name, g.referee2?.name, g.referee3?.name].filter(Boolean),
          home: {
            code: hCode,
            name: g.local?.club?.editorialName || g.local?.club?.abbreviatedName || g.local?.club?.name || 'Local',
            fullName: g.local?.club?.name || 'Local',
            logo: g.local?.club?.images?.crest || '',
            score: isPost || isLive ? String(hs) : '',
            record: hRec.w + hRec.l > 0 ? `${hRec.w}-${hRec.l}` : '',
            rank: hRec.rank || null,
            form: hRec.form.slice(-5).join(''),
          },
          away: {
            code: aCode,
            name: g.road?.club?.editorialName || g.road?.club?.abbreviatedName || g.road?.club?.name || 'Visita',
            fullName: g.road?.club?.name || 'Visita',
            logo: g.road?.club?.images?.crest || '',
            score: isPost || isLive ? String(as) : '',
            record: aRec.w + aRec.l > 0 ? `${aRec.w}-${aRec.l}` : '',
            rank: aRec.rank || null,
            form: aRec.form.slice(-5).join(''),
          },
        };
      });

    return res.status(200).json({ ok: true, seasonCode, count: games.length, games });
  } catch (err) {
    return res.status(200).json({ ok: false, count: 0, games: [], error: err.message });
  }
};
