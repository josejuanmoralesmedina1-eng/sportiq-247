// SportIQ — Anonymous Private Visitor Telemetry (Vercel Geo Headers -> Supabase)
// Captures Country, City, Region, Device Type (Celular/Tablet/PC), OS, and Browser without cookies or personal data.

function parseUserAgent(uaRaw) {
  const ua = String(uaRaw || '');
  const isBot = /bot|crawl|spider|gpt|claude|perplexity|headless|curl|wget|python|node-fetch/i.test(ua);
  const isTablet = /ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua);
  const isMobile = !isTablet && /mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua);
  const deviceType = isBot ? 'Bot' : isTablet ? 'Tablet' : isMobile ? 'Celular' : 'PC';

  let os = 'Otro';
  if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Otro';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua)) browser = 'Safari';

  return { deviceType, os, browser, isBot };
}

function safeDecode(val, fallback = 'Desconocido') {
  if (!val) return fallback;
  try {
    return decodeURIComponent(String(val)).slice(0, 80);
  } catch {
    return String(val).slice(0, 80);
  }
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
    const { deviceType, os, browser, isBot } = parseUserAgent(req.headers['user-agent']);
    if (isBot) {
      return res.status(200).json({ ok: true, ignored: 'bot' });
    }

    const country = safeDecode(req.headers['x-vercel-ip-country'], 'N/D');
    const region = safeDecode(req.headers['x-vercel-ip-country-region'], '');
    const city = safeDecode(req.headers['x-vercel-ip-city'], 'Desconocida');

    const row = {
      country,
      region,
      city,
      device_type: deviceType,
      os,
      browser,
      screen: String(body.screen || '').slice(0, 24),
      lang: String(body.lang || '').slice(0, 16),
      path: String(body.path || '/').slice(0, 80),
      ref_host: String(body.refHost || 'direct').slice(0, 80),
    };

    const r = await fetch(`${supabaseUrl}/rest/v1/page_visits`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
    });

    return res.status(200).json({ ok: r.ok });
  } catch {
    return res.status(200).json({ ok: false });
  }
};
