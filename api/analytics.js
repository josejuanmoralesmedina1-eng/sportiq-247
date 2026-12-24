// SportIQ — Private Owner-Only Visitor Analytics Dashboard (Vercel Serverless)
// Access: https://sportiq-247.vercel.app/api/analytics?key=TU_CLAVE_SECRETA

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tally(arr, fn) {
  const m = new Map();
  for (const x of arr) {
    const k = fn(x) || 'Desconocido';
    m.set(k, (m.get(k) || 0) + 1);
  }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noai');
  res.setHeader('Cache-Control', 'no-store');

  const secret = process.env.ANALYTICS_SECRET || '';
  const provided = String(req.query?.key || req.headers['x-analytics-key'] || '');
  if (!secret || provided !== secret) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ ok: false, error: 'Supabase env vars not set in Vercel' });
  }

  try {
    const since30d = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
    const r = await fetch(
      `${supabaseUrl}/rest/v1/page_visits?created_at=gte.${encodeURIComponent(since30d)}&order=created_at.desc&limit=1000`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      }
    );
    if (!r.ok) {
      const errTxt = await r.text();
      return res.status(500).json({ ok: false, error: `Supabase ${r.status}: ${errTxt.slice(0, 140)}` });
    }
    const allRows = await r.json();
    const rows = allRows.filter((x) => !String(x.path || '').startsWith('/mview/'));
    const fallbackMviews = allRows.filter((x) => String(x.path || '').startsWith('/mview/'));

    // Also load silent visitor_match_interest (primary table, or reconstruct from fallbackMviews + sealed_predictions)
    let viewedMatches = [];
    try {
      const vmiR = await fetch(
        `${supabaseUrl}/rest/v1/visitor_match_interest?order=view_count.desc,last_viewed_at.desc&limit=100`,
        { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
      );
      if (vmiR.ok) {
        viewedMatches = await vmiR.json();
      }
    } catch {
      // ignore
    }
    if (!viewedMatches.length && fallbackMviews.length) {
      const byUid = new Map();
      for (const fv of fallbackMviews) {
        let meta = null;
        try { meta = JSON.parse(fv.ref_host || '{}'); } catch { meta = null; }
        if (!meta || meta.t !== 'mview' || !meta.u) continue;
        const cur = byUid.get(meta.u);
        if (cur) {
          cur.view_count += 1;
        } else {
          byUid.set(meta.u, {
            uid: meta.u,
            sport: meta.s || '',
            league_label: meta.l || '',
            matchup: meta.m || meta.u,
            public_fav_name: meta.fn || '',
            public_prob_pct: meta.pp ?? null,
            council_prob_pct: meta.cp ?? null,
            council_alert: meta.ca || 'GREEN',
            sim10k_prob_pct: meta.sp ?? null,
            ia_model_prob_pct: meta.ip ?? null,
            view_count: 1,
            verified: false,
            public_hit: null,
            council_hit: null,
            sim10k_hit: null,
            ia_hit: null,
            actual_score: null,
          });
        }
      }
      viewedMatches = Array.from(byUid.values()).sort((a, b) => b.view_count - a.view_count);
    }

    const now = Date.now();
    const last24h = rows.filter((x) => now - new Date(x.created_at).getTime() <= 24 * 3600 * 1000);
    const last7d = rows.filter((x) => now - new Date(x.created_at).getTime() <= 7 * 86400 * 1000);

    const byCountry = tally(rows, (x) => x.country);
    const byCity = tally(rows, (x) => `${x.city || 'Desconocida'} (${x.country || 'N/D'})`).slice(0, 12);
    const byDevice = tally(rows, (x) => x.device_type);
    const byOs = tally(rows, (x) => x.os);

    const verifiedViews = viewedMatches.filter((x) => x.verified);
    const hitRateOf = (key) => {
      const arr = verifiedViews.filter((x) => typeof x[key] === 'boolean');
      if (!arr.length) return null;
      const w = arr.filter((x) => x[key]).length;
      return { won: w, total: arr.length, pct: +((w / arr.length) * 100).toFixed(1) };
    };
    const interestAudit = {
      totalUniqueMatchesOpened: viewedMatches.length,
      totalMatchOpens: viewedMatches.reduce((a, b) => a + (Number(b.view_count) || 1), 0),
      settledCount: verifiedViews.length,
      publicApp: hitRateOf('public_hit'),
      council10th: hitRateOf('council_hit'),
      sim10k: hitRateOf('sim10k_hit'),
      iaModel: hitRateOf('ia_hit'),
      topMatches: viewedMatches.slice(0, 40),
    };

    if (String(req.query?.format || '') === 'json') {
      return res.status(200).json({
        ok: true,
        totals: { last24h: last24h.length, last7d: last7d.length, last30d: rows.length },
        byCountry,
        byCity,
        byDevice,
        byOs,
        interestAudit,
        recent: rows.slice(0, 40),
      });
    }

    const fmtCDMX = (iso) =>
      new Intl.DateTimeFormat('es-MX', {
        timeZone: 'America/Mexico_City',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(iso));

    const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="robots" content="noindex,nofollow,noai" />
<title>SportIQ — Panel Privado de Visitas</title>
<style>
  body{margin:0;padding:18px;font-family:Inter,system-ui,sans-serif;background:#07090f;color:#f1f5f9}
  .wrap{max-width:980px;margin:0 auto}
  h1{font-size:20px;margin:0 0 12px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:16px}
  .card{background:#121726;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:12px 14px}
  .k-val{font-size:26px;font-weight:900;color:#34d399;margin-top:4px}
  .k-lbl{font-size:12px;color:#94a3b8}
  .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-bottom:16px}
  ul{margin:8px 0 0;padding-left:18px;font-size:13px;line-height:1.6}
  table{width:100%;border-collapse:collapse;font-size:12.5px}
  th,td{padding:8px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left}
  th{color:#94a3b8;font-size:11px;text-transform:uppercase}
  .scroll{overflow-x:auto}
</style></head><body><div class="wrap">
  <h1>🔐 SportIQ — Estadísticas Privadas de Visitas</h1>
  <div class="kpis">
    <div class="card"><div class="k-lbl">Últimas 24 horas</div><div class="k-val">${last24h.length}</div></div>
    <div class="card"><div class="k-lbl">Últimos 7 días</div><div class="k-val" style="color:#38bdf8">${last7d.length}</div></div>
    <div class="card"><div class="k-lbl">Últimos 30 días</div><div class="k-val" style="color:#c084fc">${rows.length}</div></div>
  </div>
  <div class="grid2">
    <div class="card"><strong>🌍 Países</strong><ul>${byCountry.map(([k, v]) => `<li>${escapeHtml(k)}: <strong>${v}</strong></li>`).join('') || '<li>Sin visitas aún</li>'}</ul></div>
    <div class="card"><strong>🏙️ Ciudades Top</strong><ul>${byCity.map(([k, v]) => `<li>${escapeHtml(k)}: <strong>${v}</strong></li>`).join('') || '<li>Sin visitas aún</li>'}</ul></div>
    <div class="card"><strong>📱 Dispositivos y Sistemas</strong><ul>${byDevice.map(([k, v]) => `<li>${escapeHtml(k)}: <strong>${v}</strong></li>`).join('')}${byOs.map(([k, v]) => `<li style="color:#94a3b8">${escapeHtml(k)}: ${v}</li>`).join('')}</ul></div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <strong>🎯 Auditoría Privada — Partidos Más Abiertos por Visitantes (${interestAudit.totalMatchOpens} aperturas · ${interestAudit.totalUniqueMatchesOpened} juegos)</strong>
    <div class="kpis" style="margin-top:10px">
      <div class="card"><div class="k-lbl">App Pública (acierto)</div><div class="k-val" style="font-size:20px">${interestAudit.publicApp ? `${interestAudit.publicApp.pct}% (${interestAudit.publicApp.won}/${interestAudit.publicApp.total})` : 'Pendiente'}</div></div>
      <div class="card"><div class="k-lbl">Consejo 10º Hombre</div><div class="k-val" style="font-size:20px;color:#38bdf8">${interestAudit.council10th ? `${interestAudit.council10th.pct}% (${interestAudit.council10th.won}/${interestAudit.council10th.total})` : 'Pendiente'}</div></div>
      <div class="card"><div class="k-lbl">Simulación 10,000</div><div class="k-val" style="font-size:20px;color:#c084fc">${interestAudit.sim10k ? `${interestAudit.sim10k.pct}% (${interestAudit.sim10k.won}/${interestAudit.sim10k.total})` : 'Pendiente'}</div></div>
      <div class="card"><div class="k-lbl">Modelo IA Puro</div><div class="k-val" style="font-size:20px;color:#fbbf24">${interestAudit.iaModel ? `${interestAudit.iaModel.pct}% (${interestAudit.iaModel.won}/${interestAudit.iaModel.total})` : 'Pendiente'}</div></div>
    </div>
    <div class="scroll"><table>
      <thead><tr><th>Vistas</th><th>Partido</th><th>Liga</th><th>App Pública</th><th>Consejo</th><th>10k Sims</th><th>IA Puro</th><th>Resultado Real</th></tr></thead>
      <tbody>${viewedMatches
        .slice(0, 30)
        .map(
          (m) =>
            `<tr><td><strong>${m.view_count || 1}</strong></td><td>${escapeHtml(m.matchup)}</td><td>${escapeHtml(m.league_label || m.sport)}</td><td>${escapeHtml(m.public_fav_name || '—')} (${m.public_prob_pct ?? '—'}%)</td><td>${m.council_prob_pct ?? '—'}% (${escapeHtml(m.council_alert || 'OK')})</td><td>${m.sim10k_prob_pct ?? '—'}%</td><td>${m.ia_model_prob_pct ?? '—'}%</td><td>${m.verified ? `${m.public_hit ? '✅' : '❌'} ${escapeHtml(m.actual_score || '')}` : '⏳ Pendiente'}</td></tr>`
        )
        .join('') || '<tr><td colspan="8" style="color:#94a3b8">Aún no hay aperturas de partidos registradas.</td></tr>'}</tbody>
    </table></div>
  </div>
  <div class="card"><strong>🕒 Últimas 35 visitas (Hora CDMX)</strong><div class="scroll"><table>
    <thead><tr><th>Fecha / Hora</th><th>Ciudad / País</th><th>Dispositivo</th><th>Sistema</th><th>Navegador</th><th>Pantalla</th></tr></thead>
    <tbody>${rows
      .slice(0, 35)
      .map(
        (x) =>
          `<tr><td>${escapeHtml(fmtCDMX(x.created_at))}</td><td>${escapeHtml(x.city || '—')} (${escapeHtml(x.country || '—')})</td><td>${escapeHtml(x.device_type)}</td><td>${escapeHtml(x.os)}</td><td>${escapeHtml(x.browser)}</td><td>${escapeHtml(x.screen || '—')}</td></tr>`
      )
      .join('')}</tbody>
  </table></div></div>
</div></body></html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
