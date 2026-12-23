-- On/off switch for Netradyne WhatsApp alerts, and "Send now" support for the ClearQuote alert. Safe to run more than once.
create table if not exists public.netradyne_alert_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  baseline_pending boolean not null default false,
  last_sent_at timestamptz,
  updated_at timestamptz default now()
);
insert into public.netradyne_alert_settings (id) values (1) on conflict do nothing;

alter table public.netradyne_alert_settings enable row level security;
revoke all on public.netradyne_alert_settings from anon, authenticated;
grant select, update on public.netradyne_alert_settings to authenticated;
grant all on public.netradyne_alert_settings to service_role;
drop policy if exists netradyne_alert_settings_manager on public.netradyne_alert_settings;
create policy netradyne_alert_settings_manager on public.netradyne_alert_settings for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));

alter table public.clearquote_alert_settings add column if not exists send_now_requested boolean not null default false;
alter table public.clearquote_alert_settings add column if not exists last_sent_at timestamptz;
alter table public.clearquote_alert_settings add column if not exists last_error text;
