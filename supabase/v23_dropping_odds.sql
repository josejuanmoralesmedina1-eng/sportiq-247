-- SportIQ 24/7 v23 — Tabla de Movimiento de Cuotas (Dropping Odds cada 30 min)
-- Ejecuta una sola vez en: Supabase Dashboard -> SQL Editor -> New Query -> Run

create table if not exists public.odds_snapshots (
  id bigint generated always as identity primary key,
  uid text not null,
  sport text not null,
  recorded_at timestamptz not null default now(),
  fav_side text,
  fav_odds numeric(6,2),
  fav_prob_pct numeric(5,1),
  over_under numeric(6,2),
  spread numeric(6,2)
);

create index if not exists idx_odds_snap_uid_time on public.odds_snapshots (uid, recorded_at asc);
create index if not exists idx_odds_snap_time on public.odds_snapshots (recorded_at desc);

alter table public.odds_snapshots enable row level security;

drop policy if exists "public_read_odds_snapshots" on public.odds_snapshots;
create policy "public_read_odds_snapshots" on public.odds_snapshots for select using (true);
-- Solo tu Robot 24/7 (service_role) puede escribir snapshots; nadie externo puede alterarlos.
