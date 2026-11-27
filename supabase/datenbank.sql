-- Menüplaner: gemeinsame Datenbank
-- In Supabase unter «SQL Editor» einfügen und auf «Run» klicken.
-- VORHER unten bei «mitglieder» die zwei E-Mail-Adressen eintragen!

-- 1. Wer darf die Daten sehen? Nur diese E-Mail-Adressen.
create table if not exists public.mitglieder (email text primary key);
alter table public.mitglieder enable row level security;

create or replace function public.ist_mitglied()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.mitglieder
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- 2. Die Tabellen
create table if not exists public.rezepte (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.plan (
  woche text not null,          -- Montag der Woche, z. B. 2026-11-30
  slot text not null,           -- z. B. mo-a = Montag Abend
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (woche, slot)
);
create table if not exists public.einkauf_haken (
  liste text not null,          -- z. B. 2026-11-30|mo
  item text not null,
  primary key (liste, item)
);
create table if not exists public.einkauf_extra (
  id text primary key,
  liste text not null,
  data jsonb not null
);
create table if not exists public.einstellungen (
  key text primary key,
  value jsonb not null
);

-- 3. Schutz: nur angemeldete Familienmitglieder dürfen lesen und schreiben.
--    Ausserdem Änderungen in Echtzeit an die Handys melden.
do $$
declare t text;
begin
  foreach t in array array['rezepte', 'plan', 'einkauf_haken', 'einkauf_extra', 'einstellungen'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "nur Familie" on public.%I', t);
    execute format('create policy "nur Familie" on public.%I for all to authenticated using (public.ist_mitglied()) with check (public.ist_mitglied())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('alter table public.%I replica identity full', t);
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- 4. Eure zwei E-Mail-Adressen (genau so, wie ihr euch anmeldet)
insert into public.mitglieder (email) values
  ('ERSTE-EMAIL@BEISPIEL.CH'),
  ('ZWEITE-EMAIL@BEISPIEL.CH')
on conflict do nothing;
