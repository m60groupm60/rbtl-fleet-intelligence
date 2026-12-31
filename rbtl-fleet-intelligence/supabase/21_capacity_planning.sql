-- Capacity planning: Amazon route targets, the routes we commit to (ECP), spare driver targets, planning notes and an amendment history. Safe to run more than once.
create table if not exists public.capacity_plan (
  plan_date date primary key,
  route_target int,
  ecp int,
  notes text not null default '',
  updated_at timestamptz not null default now()
);
create table if not exists public.capacity_week (
  week_start date primary key,
  spare_driver_target int,
  notes text not null default '',
  updated_at timestamptz not null default now()
);
create table if not exists public.capacity_history (
  id bigserial primary key,
  changed_at timestamptz not null default now(),
  changed_by uuid default auth.uid(),
  plan_date date not null,
  field text not null,
  old_value text,
  new_value text
);
alter table public.capacity_plan enable row level security;
alter table public.capacity_week enable row level security;
alter table public.capacity_history enable row level security;
revoke all on public.capacity_plan, public.capacity_week, public.capacity_history from anon, authenticated;
grant select, insert, update, delete on public.capacity_plan, public.capacity_week, public.capacity_history to authenticated;
grant usage, select on sequence public.capacity_history_id_seq to authenticated;
grant all on public.capacity_plan, public.capacity_week, public.capacity_history to service_role;
grant usage, select on sequence public.capacity_history_id_seq to service_role;
drop policy if exists capacity_plan_manager on public.capacity_plan;
create policy capacity_plan_manager on public.capacity_plan for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists capacity_week_manager on public.capacity_week;
create policy capacity_week_manager on public.capacity_week for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists capacity_history_manager on public.capacity_history;
create policy capacity_history_manager on public.capacity_history for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
