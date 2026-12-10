create table if not exists public.working_hours (
 driver_id text not null, reservation_id text not null, work_date date not null, driver_name text not null,
 scheduled_minutes integer not null, clock_in timestamptz, clock_out timestamptz, synced_at timestamptz not null default now(),
 primary key(driver_id,work_date,reservation_id)
);
create table if not exists public.working_hours_amendments (
 id bigint generated always as identity primary key, driver_id text not null, reservation_id text not null, work_date date not null,
 corrected_in timestamptz not null, corrected_out timestamptz not null, reason text not null, evidence text not null,
 original_in timestamptz, original_out timestamptz, amended_by uuid not null default auth.uid(), amended_at timestamptz not null default now(),
 foreign key(driver_id,work_date,reservation_id) references public.working_hours(driver_id,work_date,reservation_id),
 check(corrected_out > corrected_in), check(length(trim(evidence))>0), check(length(trim(reason))>0)
);
alter table public.working_hours enable row level security;
alter table public.working_hours_amendments enable row level security;
revoke all on public.working_hours,public.working_hours_amendments from anon,authenticated;
grant select on public.working_hours,public.working_hours_amendments to authenticated;
grant insert(driver_id,reservation_id,work_date,corrected_in,corrected_out,reason,evidence) on public.working_hours_amendments to authenticated;
grant usage on sequence public.working_hours_amendments_id_seq to authenticated;
grant all on public.working_hours,public.working_hours_amendments to service_role;
create policy wh_read on public.working_hours for select to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
create policy wha_read on public.working_hours_amendments for select to authenticated using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
create policy wha_insert on public.working_hours_amendments for insert to authenticated with check (amended_by=auth.uid() and exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
create or replace function public.wh_snapshot() returns trigger language plpgsql set search_path=public as $$ begin
 select clock_in,clock_out into new.original_in,new.original_out from public.working_hours where driver_id=new.driver_id and work_date=new.work_date and reservation_id=new.reservation_id;
 return new; end; $$;
create trigger wh_snapshot before insert on public.working_hours_amendments for each row execute function public.wh_snapshot();
