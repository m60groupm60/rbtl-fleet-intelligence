-- ClearQuote daily check alert settings. Safe to run more than once.
create table if not exists public.clearquote_alert_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  send_time text not null default '11:00',
  message_template text not null default E'⚠️ *OUTSTANDING CLEARQUOTE INSPECTIONS* ⚠️\n\nThe following drivers have outstanding ClearQuote inspections:\n\n{list}\n\nPlease complete your inspections immediately.\n\n🚐 *ClearQuote MUST be completed before EVERY route.*\n\nClearQuote is there to protect you from being held responsible for damage caused by another driver. Ensure all existing damage is photographed and reported before starting your route.',
  line_template text not null default '❌ {driver} | {vehicle}',
  all_done_template text not null default E'✅ *ClearQuote Daily Check – {date}*\nAll {total} vans have completed their Daily Check.',
  last_sent_date date,
  updated_at timestamptz default now()
);
insert into public.clearquote_alert_settings (id) values (1) on conflict do nothing;

alter table public.clearquote_alert_settings enable row level security;
revoke all on public.clearquote_alert_settings from anon, authenticated;
grant select, update on public.clearquote_alert_settings to authenticated;
grant all on public.clearquote_alert_settings to service_role;
drop policy if exists clearquote_alert_settings_manager on public.clearquote_alert_settings;
create policy clearquote_alert_settings_manager on public.clearquote_alert_settings for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
