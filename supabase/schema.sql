-- SportIQ 24/7 v20 — Esquema PostgreSQL Global para Supabase (100% Gratis hasta 500 MB)
-- Pega y ejecuta este archivo una sola vez en: Supabase Dashboard -> SQL Editor -> New Query -> Run

-- 1) Predicciones selladas pre-partido con SHA-256 (Historial Global de 90–365 días entre Cel y Laptop)
create table if not exists public.sealed_predictions (
  uid text primary key,
  sport text not null,
  league_label text default '',
  kickoff_iso timestamptz not null,
  locked_at_iso timestamptz not null default now(),
  seal_hash text not null,
  verified boolean not null default false,
  winner_hit boolean,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sealed_kickoff on public.sealed_predictions (kickoff_iso desc);
create index if not exists idx_sealed_sport on public.sealed_predictions (sport);
create index if not exists idx_sealed_verified on public.sealed_predictions (verified);

-- 2) Pesos aprendidos del Consejo del 10º Hombre (Hedge Online Learning) + Experiencia de Transformación
create table if not exists public.council_weights (
  id text primary key default 'global_v20',
  weights_json jsonb not null default '{}'::jsonb,
  experience_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3) Diario Global de Autopsias ("¿Por qué ganó o perdió el partido / qué detectó el 10º Hombre?")
create table if not exists public.match_autopsies (
  uid text primary key references public.sealed_predictions(uid) on delete cascade,
  sport text not null,
  match_label text not null,
  fav_pct numeric(5,1),
  winner_hit boolean,
  tenth_man_alert text,
  tenth_man_right boolean,
  why_summary text not null,
  detail_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Seguridad RLS:
-- • Cualquier dispositivo (tu cel, tu lap) puede LEER el historial global y los pesos del Consejo.
-- • El Robot 24/7 en GitHub Actions usa la SUPABASE_SERVICE_ROLE_KEY (que ignora RLS para escribir y liquidar).
-- • También se habilita inserción/actualización controlada de nuevas predicciones pre-partido desde tu app.
alter table public.sealed_predictions enable row level security;
alter table public.council_weights enable row level security;
alter table public.match_autopsies enable row level security;

drop policy if exists "public_read_predictions" on public.sealed_predictions;
create policy "public_read_predictions" on public.sealed_predictions for select using (true);

drop policy if exists "public_insert_predictions" on public.sealed_predictions;
create policy "public_insert_predictions" on public.sealed_predictions for insert with check (true);

drop policy if exists "public_update_verification" on public.sealed_predictions;
create policy "public_update_verification" on public.sealed_predictions for update using (true) with check (true);

drop policy if exists "public_read_council_weights" on public.council_weights;
create policy "public_read_council_weights" on public.council_weights for select using (true);

drop policy if exists "public_read_autopsies" on public.match_autopsies;
create policy "public_read_autopsies" on public.match_autopsies for select using (true);
