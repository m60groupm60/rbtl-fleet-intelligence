-- Copy of Amazon's driver roster, refreshed daily by the Mac (scripts/sync-roster.ts). Read by the hub's "Driver Roster" page. Safe to run more than once.
create table if not exists public.amazon_roster (
  person_id text primary key,
  name text not null,
  amazon_status text,
  email text,
  phone text,
  reserved_days int not null default 0,
  last_worked date,
  updated_at timestamptz not null default now()
);
alter table public.amazon_roster enable row level security;
revoke all on public.amazon_roster from anon, authenticated;
grant select on public.amazon_roster to authenticated;
grant all on public.amazon_roster to service_role;
drop policy if exists amazon_roster_manager_read on public.amazon_roster;
create policy amazon_roster_manager_read on public.amazon_roster for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
