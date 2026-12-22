-- One WhatsApp message per alert type, edited from the hub (manager only). Safe to run twice.
create table if not exists public.alert_message (
  alert_name text primary key,
  template text not null,
  updated_at timestamptz default now()
);
insert into public.alert_message (alert_name, template) values
('Speeding Alert', '🚨**SPEEDING ALERT**🚨
{driver} | {vehicle} | {alert}
Reduce your speed and adhere to the legal speed limit at all times.'),
('Traffic Light Violation', '🚦**TRAFFIC LIGHT VIOLATION**🚦
{driver} | {vehicle} | {alert}
Ensure you comply with all traffic signals. Never proceed through a red light.'),
('Driver Distraction', '📱 **DRIVER DISTRACTION** 📱
{driver} | {vehicle} | {alert}
Keep your eyes on the road and avoid all distractions whilst driving.'),
('Sign Violation', '🛑 **SIGN VIOLATION** 🛑
{driver} | {vehicle} | {alert}
Ensure you observe and comply with all road signs, including coming to a complete stop at STOP signs.'),
('Following Distance', '🚗🚙 **FOLLOWING DISTANCE** 🚗🚙
{driver} | {vehicle} | {alert}
Increase your following distance and maintain a safe gap from the vehicle ahead at all times.')
on conflict (alert_name) do nothing;
alter table public.alert_message enable row level security;
revoke all on public.alert_message from anon, authenticated;
grant select, update on public.alert_message to authenticated;
grant all on public.alert_message to service_role;
drop policy if exists alert_message_read on public.alert_message;
create policy alert_message_read on public.alert_message for select to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
drop policy if exists alert_message_update on public.alert_message;
create policy alert_message_update on public.alert_message for update to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager')) with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
