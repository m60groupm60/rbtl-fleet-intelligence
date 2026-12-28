-- A log of drivers whose Amazon status changed (shown as an alert at the top of Driver Management). Safe to run more than once.
create table if not exists public.amazon_status_changes (
  id bigint generated always as identity primary key,
  person_id text not null,
  name text not null,
  old_status text,
  new_status text,
  changed_at timestamptz not null default now(),
  acknowledged boolean not null default false,
  notified boolean not null default false
);
alter table public.amazon_status_changes enable row level security;
revoke all on public.amazon_status_changes from anon, authenticated;
grant select, update on public.amazon_status_changes to authenticated;
grant all on public.amazon_status_changes to service_role;
drop policy if exists amazon_status_changes_manager_read on public.amazon_status_changes;
create policy amazon_status_changes_manager_read on public.amazon_status_changes for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists amazon_status_changes_manager_update on public.amazon_status_changes;
create policy amazon_status_changes_manager_update on public.amazon_status_changes for update to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
alter table public.amazon_status_changes add column if not exists notified boolean not null default false;
