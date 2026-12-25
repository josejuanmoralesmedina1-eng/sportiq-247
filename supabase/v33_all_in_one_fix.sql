-- ============================================================================
-- SportIQ 24/7 v33 — SCRIPT ÚNICO TODO-EN-UNO PARA SUPABASE
-- Pega TODO este bloque en: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- Qué hace en 1 solo clic (100% seguro e idempotente):
--   1. Crea las 4 tablas faltantes (visitas Facebook, clics silenciosos, dropping odds, mensajes)
--   2. Blinda la seguridad RLS (cierra escritura pública con anonKey en sealed_predictions)
--   3. Elimina los 3 partidos fantasma "TBD vs TBD"
--   4. Elimina los ~150 partidos duplicados (conserva 1 fila canónica por evento)
--   5. Recalifica las falsas derrotas causadas por el bug de `favSide` vacío (usando solo marcadores reales ya guardados)
-- ============================================================================

-- 1) TABLA PRIVADA: Visitas y analítica (país, ciudad, celular/PC, tráfico Facebook)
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

-- 2) TABLAS PRIVADAS: Telemetría silenciosa de partidos abiertos por visitantes
create table if not exists public.visitor_match_interest (
  uid text primary key,
  sport text not null,
  league_label text default '',
  home_name text default '',
  away_name text default '',
  matchup text not null,
  kickoff_iso timestamptz,
  match_state_at_seal text not null default 'pre',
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
  view_count integer not null default 1,
  first_viewed_at timestamptz not null default now(),
  last_viewed_at timestamptz not null default now(),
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
alter table public.visitor_match_interest enable row level security;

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
alter table public.visitor_interest_events enable row level security;

-- 3) TABLA PÚBLICA (SOLO LECTURA): Historial Dropping Odds cada 30 min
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

-- 4) TABLA PRIVADA: Respaldo de mensajes de contacto
create table if not exists public.contact_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  sender_name text default '',
  sender_email text not null,
  topic text default '',
  message text not null,
  country text default 'N/D'
);
create index if not exists idx_contact_messages_created on public.contact_messages (created_at desc);
alter table public.contact_messages enable row level security;

-- 5) BLINDAJE DE SEGURIDAD RLS: Cerrar escritura pública anónima en sealed_predictions
--    (Solo tu Robot 24/7 con service_role podrá escribir y liquidar; nadie en internet puede alterar tu historial)
drop policy if exists "public_insert_predictions" on public.sealed_predictions;
drop policy if exists "public_update_verification" on public.sealed_predictions;

-- 6) PURGAR PARTIDOS FANTASMA "TBD vs TBD"
delete from public.sealed_predictions
where coalesce(payload->>'homeName', '') ~* '^(tbd|por definir|winner|loser)$'
   or coalesce(payload->>'awayName', '') ~* '^(tbd|por definir|winner|loser)$';

-- 7) REPARAR FALSAS DERROTAS POR BUG DE `favSide` VACÍO (solo marcadores oficiales ya cerrados)
update public.sealed_predictions
set
  winner_hit = case
    when coalesce(payload->'prediction'->>'winnerMode', 'moneyline') = 'double_chance' then
      (payload->'actual'->>'winnerSide') in (
        coalesce(nullif(payload->'prediction'->>'favSide', ''), nullif(payload->'prediction'->>'winnerSide', '')),
        'draw'
      )
    else
      (payload->'actual'->>'winnerSide') = coalesce(
        nullif(payload->'prediction'->>'favSide', ''),
        nullif(payload->'prediction'->>'winnerSide', '')
      )
  end,
  payload = jsonb_set(
    payload,
    '{verification,winnerHit}',
    to_jsonb(
      case
        when coalesce(payload->'prediction'->>'winnerMode', 'moneyline') = 'double_chance' then
          (payload->'actual'->>'winnerSide') in (
            coalesce(nullif(payload->'prediction'->>'favSide', ''), nullif(payload->'prediction'->>'winnerSide', '')),
            'draw'
          )
        else
          (payload->'actual'->>'winnerSide') = coalesce(
            nullif(payload->'prediction'->>'favSide', ''),
            nullif(payload->'prediction'->>'winnerSide', '')
          )
      end
    ),
    true
  ),
  updated_at = now()
where verified = true
  and nullif(payload->'actual'->>'winnerSide', '') is not null
  and coalesce(
    nullif(payload->'prediction'->>'favSide', ''),
    nullif(payload->'prediction'->>'winnerSide', '')
  ) is not null;

-- 8) ELIMINAR DUPLICADOS (ej. `nfl_401873140` vs `football/nfl::401873140`)
--    Conserva 1 sola fila por (sport, eventId): prefiere la canónica con `::` y ya verificada
with ranked as (
  select
    uid,
    row_number() over (
      partition by sport, coalesce(nullif(payload->>'espnEventId', ''), substring(uid from '([0-9]{6,})$'), uid)
      order by
        (case when verified then 1 else 0 end) desc,
        (case when position('::' in uid) > 0 then 1 else 0 end) desc,
        (case when nullif(payload->'prediction'->>'winnerSide', '') is not null then 1 else 0 end) desc,
        locked_at_iso asc
    ) as rn
  from public.sealed_predictions
)
delete from public.sealed_predictions
where uid in (select uid from ranked where rn > 1);

-- 9) VERIFICACIÓN FINAL (te muestra el resumen limpio al instante)
select
  count(*) as total_unicos,
  count(*) filter (where verified = true) as verificados,
  count(*) filter (where verified = true and winner_hit = true) as ganados,
  count(*) filter (where verified = true and winner_hit = false) as perdidos,
  round(
    100.0 * count(*) filter (where verified = true and winner_hit = true)
    / nullif(count(*) filter (where verified = true and winner_hit is not null), 0),
    1
  ) as win_rate_real_pct
from public.sealed_predictions;
