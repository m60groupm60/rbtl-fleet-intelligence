-- Remembers which Amazon-vs-hub differences you have reviewed, so Amazon Roster can show "Up to date". Safe to run more than once.
create table if not exists public.roster_reviews (
  review_key text primary key,
  reviewed_at timestamptz not null default now()
);
alter table public.roster_reviews enable row level security;
revoke all on public.roster_reviews from anon, authenticated;
grant select, insert, update, delete on public.roster_reviews to authenticated;
grant all on public.roster_reviews to service_role;
drop policy if exists roster_reviews_manager on public.roster_reviews;
create policy roster_reviews_manager on public.roster_reviews for all to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='manager'))
  with check (exists(select 1 from public.profiles where id=auth.uid() and role='manager'));
