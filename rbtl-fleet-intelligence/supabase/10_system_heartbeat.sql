-- Heartbeat notes left by the Amazon pull on the Mac, read by the server's problem watcher. Safe to run more than once.
create table if not exists public.system_heartbeat (
  name text primary key,
  last_ok_at timestamptz,
  last_status text not null default 'ok',
  last_reason text,
  updated_at timestamptz not null default now()
);
alter table public.system_heartbeat enable row level security;
