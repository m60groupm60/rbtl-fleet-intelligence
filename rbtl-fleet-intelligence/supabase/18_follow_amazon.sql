-- Lets a driver be kept out of the automatic "hub status follows Amazon status" update. Safe to run more than once.
alter table public.ops_drivers add column if not exists follow_amazon boolean not null default true;
