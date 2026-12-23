-- SportIQ 24/7 — Seguridad RLS (Solo Lectura Pública) + Tabla Privada de Visitas
-- Pega y ejecuta este archivo una sola vez en: Supabase Dashboard -> SQL Editor -> New Query -> Run

-- 1) Tabla privada de analítica anónima (país, ciudad, dispositivo, navegador)
--    Nadie público puede leerla ni escribirla; SOLO tu servidor de Vercel (service_role) tiene acceso.
create table if not exists public.page_visits (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  country text default 'N/D',
  region text default '',
  city text default 'Desconocida',
  device_type text default 'PC',
  os text default 'Otro',
  browser text default 'Otro',
  screen text default '',
  lang text default '',
  path text default '/',
  ref_host text default 'direct'
);

create index if not exists idx_page_visits_created on public.page_visits (created_at desc);

alter table public.page_visits enable row level security;
-- Sin políticas públicas => 100% privada (solo accesible con SUPABASE_SERVICE_ROLE_KEY desde Vercel)

-- 2) Blindar historial global contra modificaciones externas:
--    Los visitantes pueden LEER el historial (SELECT), pero SOLO tu Robot 24/7 en GitHub Actions
--    (con service_role) puede insertar nuevos sellos o liquidar partidos finalizados.
drop policy if exists "public_insert_predictions" on public.sealed_predictions;
drop policy if exists "public_update_verification" on public.sealed_predictions;
