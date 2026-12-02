-- Jalankan SQL ini sekali di Supabase Dashboard -> SQL Editor
-- agar JadwalKu AI bisa menyimpan dan menyinkronkan jadwal secara online.

create table if not exists public.jadwalku_state (
  id text primary key,
  events jsonb not null default '[]'::jsonb,
  chat_history jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.jadwalku_state enable row level security;

drop policy if exists "Allow public read/write jadwalku_state" on public.jadwalku_state;
create policy "Allow public read/write jadwalku_state"
  on public.jadwalku_state
  for all
  using (true)
  with check (true);
