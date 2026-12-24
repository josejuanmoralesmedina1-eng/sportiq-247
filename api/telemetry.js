// SportIQ 24/7 v30 — Silent Internal Visitor Match-Interest & Isolated Pre-Match Seal Telemetry
// • 100% invisible on public UI; zero interference with public predictions or UX.
// • Records which matches visitors open (e.g. from Facebook), seals pre-match snapshots of
//   Public App vs 10th-Man Council vs 10k Sims vs IA Model with SHA-256, and grades outcomes
//   automatically via GitHub Actions 24/7.
// • Built-in zero-downtime fallback: if `visitor_match_interest` table is not yet created in Supabase,
//   transparently stores compact sealed telemetry in existing `page_visits` so ZERO visitor clicks are lost!

const crypto = require('node:crypto');

function parseDeviceMini(uaRaw) {
  const ua = String(uaRaw || '');
  const isBot = /bot|crawl|spider|gpt|claude|perplexity|headless|curl|wget|python|node-fetch/i.test(ua);
  const isTablet = /ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua);
  const isMobile = !isTablet && /mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua);
  return { deviceType: isBot ? 'Bot' : isTablet ? 'Tablet' : isMobile ? 'Celular' : 'PC', isBot };
}

function safeStr(v, max = 80) {
  return String(v ?? '').trim().slice(0, max);
}

function safeNum(v, lo = -1e6, hi = 1e6) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null;
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(200).json({ ok: false, skipped: true });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceKey) {
    return res.status(200).json({ ok: false, skipped: 'env_not_configured' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { deviceType, isBot } = parseDeviceMini(req.headers['user-agent']);
    if (isBot) return res.status(200).json({ ok: true, ignored: 'bot' });

    const uid = safeStr(body.uid, 80);
    if (!uid) return res.status(200).json({ ok: false, skipped: 'no_uid' });

    const sport = safeStr(body.sport, 24);
    const leagueLabel = safeStr(body.leagueLabel, 60);
    const homeName = safeStr(body.homeName, 60);
    const awayName = safeStr(body.awayName, 60);
    const matchup = `${homeName} vs ${awayName}`.slice(0, 130);
    const kickoffISO = body.kickoffISO ? new Date(body.kickoffISO).toISOString() : null;
    const matchState = ['pre', 'in', 'post'].includes(body.matchState) ? body.matchState : 'pre';
    const publicFavSide = ['home', 'away', 'draw'].includes(body.publicFavSide) ? body.publicFavSide : null;
    const publicFavName = safeStr(body.publicFavName, 60);
    const publicProbPct = safeNum(body.publicProbPct, 1, 99.9);
    const publicOdds = safeNum(body.publicOdds, 1.01, 500);
    const councilProbPct = safeNum(body.councilProbPct, 1, 99.9);
    const councilAlert = safeStr(body.councilAlert, 16) || 'GREEN';
    const councilVeto = Boolean(body.councilVeto);
    const sim10kProbPct = safeNum(body.sim10kProbPct, 1, 99.9);
    const iaModelProbPct = safeNum(body.iaModelProbPct, 1, 99.9);
    const country = safeStr(decodeURIComponent(String(req.headers['x-vercel-ip-country'] || 'N/D')), 24);
    const city = safeStr(decodeURIComponent(String(req.headers['x-vercel-ip-city'] || 'Desconocida')), 60);
    const refHost = safeStr(body.refHost || 'direct', 80);
    const nowISO = new Date().toISOString();

    const sealPayload = JSON.stringify({
      uid,
      kickoffISO,
      matchState,
      publicFavSide,
      publicFavName,
      publicProbPct,
      councilProbPct,
      councilAlert,
      sim10kProbPct,
      iaModelProbPct,
    });
    const sealHash = crypto.createHash('sha256').update(sealPayload).digest('hex');

    const sbHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    };

    // 1) Try primary dedicated private table `visitor_match_interest`
    const checkR = await fetch(
      `${supabaseUrl}/rest/v1/visitor_match_interest?uid=eq.${encodeURIComponent(uid)}&select=uid,view_count`,
      { headers: sbHeaders }
    );

    if (checkR.ok) {
      const existing = await checkR.json();
      if (Array.isArray(existing) && existing.length > 0) {
        // Already sealed — ONLY bump view_count and last_viewed_at (NEVER alter pre-match sealed predictions!)
        await fetch(`${supabaseUrl}/rest/v1/visitor_match_interest?uid=eq.${encodeURIComponent(uid)}`, {
          method: 'PATCH',
          headers: { ...sbHeaders, Prefer: 'return=minimal' },
          body: JSON.stringify({
            view_count: (Number(existing[0].view_count) || 1) + 1,
            last_viewed_at: nowISO,
          }),
        });
      } else {
        await fetch(`${supabaseUrl}/rest/v1/visitor_match_interest?on_conflict=uid`, {
          method: 'POST',
          headers: { ...sbHeaders, Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({
            uid,
            sport,
            league_label: leagueLabel,
            home_name: homeName,
            away_name: awayName,
            matchup,
            kickoff_iso: kickoffISO,
            match_state_at_seal: matchState,
            public_fav_side: publicFavSide,
            public_fav_name: publicFavName,
            public_prob_pct: publicProbPct,
            public_odds: publicOdds,
            council_prob_pct: councilProbPct,
            council_alert: councilAlert,
            council_veto: councilVeto,
            sim10k_prob_pct: sim10kProbPct,
            ia_model_prob_pct: iaModelProbPct,
            seal_hash: sealHash,
            view_count: 1,
            first_viewed_at: nowISO,
            last_viewed_at: nowISO,
          }),
        });
      }

      // Append granular anonymous event (best-effort)
      await fetch(`${supabaseUrl}/rest/v1/visitor_interest_events`, {
        method: 'POST',
        headers: { ...sbHeaders, Prefer: 'return=minimal' },
        body: JSON.stringify({
          uid,
          sport,
          matchup,
          country,
          city,
          device_type: deviceType,
          ref_host: refHost,
        }),
      }).catch(() => {});

      return res.status(200).json({ ok: true, store: 'primary' });
    }

    // 2) Graceful zero-downtime fallback into existing `page_visits` table (so zero Facebook views are ever lost!)
    const compactMeta = JSON.stringify({
      t: 'mview',
      u: uid,
      s: sport,
      l: leagueLabel,
      m: matchup,
      k: kickoffISO,
      st: matchState,
      fs: publicFavSide,
      fn: publicFavName,
      pp: publicProbPct,
      po: publicOdds,
      cp: councilProbPct,
      ca: councilAlert,
      cv: councilVeto ? 1 : 0,
      sp: sim10kProbPct,
      ip: iaModelProbPct,
      sh: sealHash.slice(0, 16),
      rf: refHost,
    });

    const fbR = await fetch(`${supabaseUrl}/rest/v1/page_visits`, {
      method: 'POST',
      headers: { ...sbHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify({
        country,
        region: '',
        city,
        device_type: deviceType,
        os: 'mview',
        browser: sport || 'match',
        screen: `${publicProbPct ?? 0}|${councilProbPct ?? 0}|${sim10kProbPct ?? 0}`,
        lang: matchState,
        path: `/mview/${uid}`.slice(0, 80),
        ref_host: compactMeta,
      }),
    });

    return res.status(200).json({ ok: fbR.ok, store: 'fallback' });
  } catch {
    return res.status(200).json({ ok: false });
  }
};
