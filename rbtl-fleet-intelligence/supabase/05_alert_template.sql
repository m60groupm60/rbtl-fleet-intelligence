-- WhatsApp alert message wording, edited from the hub (manager only).
-- Safe to run more than once.
create table if not exists public.alert_template (
  id int primary key default 1,
  template text not null default '{driver} | {vehicle} | {alert}',
  updated_at timestamptz default now()
);
insert into public.alert_template (id) values (1) on conflict do nothing;
alter table public.alert_template enable row level security;
revoke all on public.alert_template from anon, authenticated;
grant select, update on public.alert_template to authenticated;
grant all on public.alert_template to service_role;
drop policy if exists alert_template_read on public.alert_template;
create policy alert_template_read on public.alert_template for select to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists alert_template_update on public.alert_template;
create policy alert_template_update on public.alert_template for update to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager')) with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
