-- Driver availability: monthly request via personal WhatsApp link. Safe to run more than once.
create table if not exists public.availability_settings (
  id int primary key default 1 check (id = 1),
  auto_send boolean not null default false,
  send_day int not null default 15 check (send_day between 1 and 28),
  send_time text not null default '09:00',
  message_template text not null default 'Hi {name}, please select the days you can work in {month}. Once you submit you cannot change them, so check carefully: {link}',
  reminder_template text not null default 'Hi {name}, a reminder to submit the days you can work in {month}: {link}',
  updated_at timestamptz default now()
);
insert into public.availability_settings (id) values (1) on conflict do nothing;

create table if not exists public.availability_requests (
  id uuid primary key default gen_random_uuid(),
  driver_id text not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  token text not null unique default (replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  send_error text,
  remind_requested boolean not null default false,
  reminded_at timestamptz,
  submitted_at timestamptz,
  unique (driver_id, month)
);

create table if not exists public.driver_availability (
  driver_id text not null,
  work_date date not null,
  available boolean not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'driver',
  primary key (driver_id, work_date)
);

alter table public.availability_settings enable row level security;
alter table public.availability_requests enable row level security;
alter table public.driver_availability enable row level security;
revoke all on public.availability_settings, public.availability_requests, public.driver_availability from anon, authenticated;
grant select, update on public.availability_settings to authenticated;
grant select, insert, update, delete on public.availability_requests to authenticated;
grant select, insert, update, delete on public.driver_availability to authenticated;
grant all on public.availability_settings, public.availability_requests, public.driver_availability to service_role;

do $$
declare t text;
begin
  foreach t in array array['availability_settings','availability_requests','driver_availability'] loop
    execute format('drop policy if exists %I on public.%I', t || '_manager', t);
    execute format($p$create policy %I on public.%I for all to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager')) with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))$p$, t || '_manager', t);
  end loop;
end $$;
