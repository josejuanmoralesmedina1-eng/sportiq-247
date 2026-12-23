-- SportIQ 24/7 v24 — Respaldo Privado de Mensajes de Contacto (Supabase)
-- Opcional: pega y ejecuta en Supabase SQL Editor para guardar copia privada de cada mensaje además del correo.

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
-- 100% privada: solo tu servidor Vercel (service_role) puede insertar y leer.
