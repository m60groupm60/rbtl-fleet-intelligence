-- Amazon collections (on-road pick-ups: counter, locker and doorstep customer returns), pulled from Amazon every 30 minutes by the server. Safe to run more than once.
create table if not exists public.amazon_collections (
  task_id text primary key,
  collection_date date not null,
  route_code text,
  driver_name text,
  kind text not null,          -- counter / locker / doorstep
  state text not null,         -- Amazon task state, e.g. PICKED_UP, PICKUP_FAILED, PENDING_PICKUP
  reason text,                 -- Amazon reason, e.g. BUSINESS_CLOSED
  place text,                  -- shop / locker address (never stored for doorstep collections)
  done_at timestamptz,         -- when it was collected or attempted
  first_seen timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists amazon_collections_date on public.amazon_collections (collection_date);
alter table public.amazon_collections enable row level security;
revoke all on public.amazon_collections from anon, authenticated;
grant select on public.amazon_collections to authenticated;
grant all on public.amazon_collections to service_role;
drop policy if exists amazon_collections_manager on public.amazon_collections;
create policy amazon_collections_manager on public.amazon_collections for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
