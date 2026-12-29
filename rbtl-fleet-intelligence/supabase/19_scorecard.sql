-- Driver scorecard: weekly Amazon scorecard numbers per driver, and the scoring settings (thresholds, weights, bands) you can edit on the Scorecard page. Safe to run more than once.
create table if not exists public.scorecard_results (
  year int not null,
  week int not null,
  transporter_id text not null,
  delivered numeric not null default 0,
  dcr numeric not null default 0,
  dsc_dpmo numeric not null default 0,
  lor_dpmo numeric not null default 0,
  pod numeric not null default 0,
  cc numeric not null default 0,
  ce numeric not null default 0,
  cdf_dpmo numeric not null default 0,
  psb numeric not null default 0,
  updated_at timestamptz not null default now(),
  primary key (year, week, transporter_id)
);
create table if not exists public.scorecard_settings (
  id int primary key default 1 check (id = 1),
  settings jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.scorecard_results enable row level security;
alter table public.scorecard_settings enable row level security;
revoke all on public.scorecard_results from anon, authenticated;
revoke all on public.scorecard_settings from anon, authenticated;
grant select, insert, update, delete on public.scorecard_results to authenticated;
grant select, insert, update, delete on public.scorecard_settings to authenticated;
grant all on public.scorecard_results to service_role;
grant all on public.scorecard_settings to service_role;
drop policy if exists scorecard_results_manager on public.scorecard_results;
create policy scorecard_results_manager on public.scorecard_results for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists scorecard_settings_manager on public.scorecard_settings;
create policy scorecard_settings_manager on public.scorecard_settings for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
