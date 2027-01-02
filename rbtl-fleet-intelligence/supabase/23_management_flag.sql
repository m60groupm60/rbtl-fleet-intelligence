-- Marks people (management) who work on the rota but should not count in driver numbers.
alter table public.ops_drivers add column if not exists is_management boolean not null default false;
