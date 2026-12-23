// SportIQ 24/7 v20 — Sincronización Global en la Nube (Supabase PostgreSQL REST)
// • Permite que el historial de 90 días y el aprendizaje del Consejo sean 100% GLOBALES
//   (se ven idénticos en tu celular, laptop y cualquier dispositivo, alimentados 24/7 por GitHub Actions).
// • Cero dependencias externas (usa REST API nativa de Supabase con CORS abierto).
// • Si aún no configuras Supabase, la app sigue funcionando perfecto en modo local sin errores.

const CLOUD_CFG_KEY = 'sportiq247_supabase_cfg_v1';

// Configurado de fábrica con tu proyecto Supabase (solo URL + anon public key segura con RLS;
// NUNCA lleva la service_role key). Así tu cel y tu lap se conectan automáticamente a la nube global!
const DEFAULT_CLOUD_CFG = {
  url: 'https://nupqrnveczwkqzkgtvyv.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51cHFybnZlY3p3a3F6a2d0dnl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5ODk1MDgsImV4cCI6MjExMzU2NTUwOH0.FLdY16z0wG9qaphyy248jRzSoeRpZ76mD6Vi_lAjg7g',
};

export function getCloudConfig() {
  try {
    const raw = localStorage.getItem(CLOUD_CFG_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p?.url && p?.anonKey) {
        return { url: String(p.url).replace(/\/+$/, ''), anonKey: String(p.anonKey).trim(), source: 'local' };
      }
    }
  } catch {
    // ignore
  }
  if (DEFAULT_CLOUD_CFG.url && DEFAULT_CLOUD_CFG.anonKey) {
    return {
      url: DEFAULT_CLOUD_CFG.url.replace(/\/+$/, ''),
      anonKey: DEFAULT_CLOUD_CFG.anonKey.trim(),
      source: 'built-in',
    };
  }
  return { url: '', anonKey: '', source: 'none' };
}

export function isCloudSyncConfigured() {
  const c = getCloudConfig();
  return Boolean(c.url && c.anonKey);
}

export function saveCloudConfig(url, anonKey) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(anonKey || '').trim();
  if (!cleanUrl || !cleanKey) {
    localStorage.removeItem(CLOUD_CFG_KEY);
    return { configured: false };
  }
  localStorage.setItem(CLOUD_CFG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
  return { configured: true, url: cleanUrl };
}

function buildHeaders(anonKey, extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

export async function testSupabaseConnection(url, anonKey) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(anonKey || '').trim();
  if (!cleanUrl || !cleanKey) return { ok: false, error: 'Falta URL o Anon Key' };
  try {
    const r = await fetch(`${cleanUrl}/rest/v1/sealed_predictions?select=uid&limit=1`, {
      headers: buildHeaders(cleanKey),
    });
    if (!r.ok) return { ok: false, error: `HTTP ${r.status} (verifica que ejecutaste supabase/schema.sql)` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error de red' };
  }
}

export async function fetchGlobalHistoryFromCloud(days = 90) {
  const cfg = getCloudConfig();
  if (!cfg.url || !cfg.anonKey) return { ok: false, entries: [] };
  try {
    const cutoffISO = new Date(Date.now() - days * 86400000).toISOString();
    const endpoint = `${cfg.url}/rest/v1/sealed_predictions?select=payload&kickoff_iso=gte.${encodeURIComponent(cutoffISO)}&order=kickoff_iso.desc&limit=1500`;
    const r = await fetch(endpoint, { headers: buildHeaders(cfg.anonKey) });
    if (!r.ok) return { ok: false, entries: [], status: r.status };
    const rows = await r.json();
    const entries = (Array.isArray(rows) ? rows : [])
      .map((row) => row?.payload)
      .filter((p) => p && p.uid);
    return { ok: true, entries };
  } catch {
    return { ok: false, entries: [] };
  }
}

export async function pushSealedEntryToCloud(entry) {
  const cfg = getCloudConfig();
  if (!cfg.url || !cfg.anonKey || !entry?.uid) return { ok: false };
  try {
    const body = {
      uid: entry.uid,
      sport: entry.sport || 'other',
      league_label: entry.leagueLabel || '',
      kickoff_iso: entry.kickoffISO || new Date().toISOString(),
      locked_at_iso: entry.lockedAtISO || new Date().toISOString(),
      seal_hash: entry.sealHash || '',
      verified: Boolean(entry.verified),
      winner_hit: typeof entry.verification?.winnerHit === 'boolean' ? entry.verification.winnerHit : null,
      payload: entry,
    };
    const r = await fetch(`${cfg.url}/rest/v1/sealed_predictions?on_conflict=uid`, {
      method: 'POST',
      headers: buildHeaders(cfg.anonKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(body),
    });
    return { ok: r.ok };
  } catch {
    return { ok: false };
  }
}

export async function fetchGlobalCouncilWeightsFromCloud() {
  const cfg = getCloudConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  try {
    const r = await fetch(`${cfg.url}/rest/v1/council_weights?id=eq.global_v20&select=weights_json,experience_json,updated_at`, {
      headers: buildHeaders(cfg.anonKey),
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}
