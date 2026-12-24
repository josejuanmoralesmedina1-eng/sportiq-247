-- SportIQ 24/7 v30 — Tabla Privada de Interés de Visitantes & Auditoría Silenciosa Multi-Motor
-- 100% PRIVADA (RLS sin políticas públicas => nadie en internet puede leerla ni escribirla;
-- SOLO Vercel y tu Robot 24/7 con SUPABASE_SERVICE_ROLE_KEY tienen acceso).
-- Opcional (si aún no la ejecutas, SportIQ guarda igual respaldo en `page_visits` sin perder ni un clic).

create table if not exists public.visitor_match_interest (
  uid text primary key,
  sport text not null,
  league_label text default '',
  home_name text default '',
  away_name text default '',
  matchup text not null,
  kickoff_iso timestamptz,
  match_state_at_seal text not null default 'pre',
  -- Instantánea sellada pre-partido (INMUTABLE una vez creada)
  public_fav_side text,
  public_fav_name text,
  public_prob_pct numeric(5,1),
  public_odds numeric(6,2),
  council_prob_pct numeric(5,1),
  council_alert text default 'GREEN',
  council_veto boolean not null default false,
  sim10k_prob_pct numeric(5,1),
  ia_model_prob_pct numeric(5,1),
  seal_hash text not null,
  -- Conteo de vistas acumuladas (Facebook / web / móvil)
  view_count integer not null default 1,
  first_viewed_at timestamptz not null default now(),
  last_viewed_at timestamptz not null default now(),
  -- Liquidación automática 24/7 al terminar el partido
  verified boolean not null default false,
  actual_winner_side text,
  actual_winner_name text,
  actual_score text,
  public_hit boolean,
  council_hit boolean,
  sim10k_hit boolean,
  ia_hit boolean,
  verified_at timestamptz
);

create index if not exists idx_vmi_views on public.visitor_match_interest (view_count desc, last_viewed_at desc);
create index if not exists idx_vmi_verified on public.visitor_match_interest (verified);

create table if not exists public.visitor_interest_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  uid text not null,
  sport text default '',
  matchup text default '',
  country text default 'N/D',
  city text default 'Desconocida',
  device_type text default 'PC',
  ref_host text default 'direct'
);

create index if not exists idx_vie_created on public.visitor_interest_events (created_at desc);

alter table public.visitor_match_interest enable row level security;
alter table public.visitor_interest_events enable row level security;
-- Sin políticas públicas => 100% privadas para auditoría interna del dueño.
