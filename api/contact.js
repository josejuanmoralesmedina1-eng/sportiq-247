// SportIQ v24 — Direct Contact Email Delivery to Owner (sportiq247@gmail.com)
// 1) Delivers email via FormSubmit (free, instant) or Resend (if RESEND_API_KEY env var is set)
// 2) Also saves a private backup copy to Supabase public.contact_messages (if configured) so zero messages are lost!

const OWNER_EMAIL = process.env.CONTACT_TO_EMAIL || 'sportiq247@gmail.com';

function isValidEmail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim());
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    // Silent anti-bot honeypot
    if (body.website || body._gotcha) {
      return res.status(200).json({ ok: true, delivered: true });
    }

    const name = String(body.name || 'Usuario SportIQ').trim().slice(0, 80);
    const email = String(body.email || '').trim().slice(0, 120);
    const topic = String(body.topic || 'Mensaje desde SportIQ').trim().slice(0, 80);
    const message = String(body.message || '').trim().slice(0, 2000);

    if (!isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: 'Por favor escribe un correo electrónico válido.' });
    }
    if (message.length < 4) {
      return res.status(400).json({ ok: false, error: 'Escribe un mensaje un poco más detallado.' });
    }

    let emailSent = false;
    let needsActivation = false;
    let savedDb = false;

    // 1) Backup in Supabase (private contact_messages table) if env vars exist
    const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (supabaseUrl && serviceKey) {
      try {
        const dbRes = await fetch(`${supabaseUrl}/rest/v1/contact_messages`, {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            sender_name: name,
            sender_email: email,
            topic,
            message,
            country: String(req.headers['x-vercel-ip-country'] || 'N/D').slice(0, 16),
          }),
        });
        savedDb = dbRes.ok;
      } catch {
        // Non-blocking
      }
    }

    // 2) Optional Resend API (if configured in Vercel env vars)
    const resendKey = process.env.RESEND_API_KEY || '';
    if (resendKey) {
      try {
        const rr = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: 'SportIQ 24/7 <onboarding@resend.dev>',
            to: [OWNER_EMAIL],
            reply_to: email,
            subject: `[SportIQ] ${topic} — ${name}`,
            text: `Nuevo mensaje desde SportIQ 24/7\n\nNombre: ${name}\nCorreo: ${email}\nTema: ${topic}\n\nMensaje:\n${message}`,
          }),
        });
        if (rr.ok) emailSent = true;
      } catch {
        // Fallback below
      }
    }

    // 3) Free FormSubmit JSON delivery straight to sportiq247@gmail.com (24s headroom within maxDuration:30)
    if (!emailSent && !body.backupOnly) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 24000);
        const fsRes = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(OWNER_EMAIL)}`, {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Referer: 'https://sportiq-247.vercel.app/',
            Origin: 'https://sportiq-247.vercel.app',
          },
          body: JSON.stringify({
            name,
            email,
            _replyto: email,
            _subject: `[SportIQ 24/7] ${topic} — de ${name}`,
            tema: topic,
            mensaje: message,
            _template: 'table',
            _captcha: 'false',
          }),
        });
        clearTimeout(timer);
        const fsData = await fsRes.json().catch(() => ({}));
        if (fsRes.ok && (fsData.success === 'true' || fsData.success === true)) {
          emailSent = true;
        } else if (/activate|confirm/i.test(String(fsData.message || ''))) {
          emailSent = true;
          needsActivation = true;
        }
      } catch {
        // Handled cleanly by native hidden-iframe form fallback on client
      }
    }

    if (emailSent || savedDb) {
      return res.status(200).json({
        ok: true,
        emailSent,
        savedDb,
        needsActivation,
        message: '✅ ¡Mensaje enviado con éxito! Te responderemos pronto a tu correo.',
      });
    }

    return res.status(200).json({
      ok: false,
      fallbackMailto: `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(`[SportIQ] ${topic}`)}&body=${encodeURIComponent(`De: ${name} (${email})\n\n${message}`)}`,
      error: 'El servidor de correo tardó en responder. Puedes enviarlo directo con tu app de correo en 1 clic.',
    });
  } catch {
    return res.status(400).json({ ok: false, error: 'Solicitud inválida.' });
  }
};
