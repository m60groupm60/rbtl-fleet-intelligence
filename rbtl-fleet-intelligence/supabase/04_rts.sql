create table if not exists public.working_hours_finish_evidence (
 driver_id text not null, work_date date not null, last_event timestamptz not null,
 route_codes text[] not null, synced_at timestamptz not null default now(),
 primary key(driver_id,work_date)
);
alter table public.working_hours_finish_evidence enable row level security;
revoke all on public.working_hours_finish_evidence from anon,authenticated;
grant select on public.working_hours_finish_evidence to authenticated;
grant all on public.working_hours_finish_evidence to service_role;
drop policy if exists finish_read on public.working_hours_finish_evidence;
create policy finish_read on public.working_hours_finish_evidence for select to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
