-- Amazon shows "-" for a measure when a driver has too little data. Allow that (stored as empty) instead of forcing 0. Safe to run more than once.
alter table public.scorecard_results alter column dcr drop not null;
alter table public.scorecard_results alter column dsc_dpmo drop not null;
alter table public.scorecard_results alter column lor_dpmo drop not null;
alter table public.scorecard_results alter column pod drop not null;
alter table public.scorecard_results alter column cc drop not null;
alter table public.scorecard_results alter column cdf_dpmo drop not null;
alter table public.scorecard_results alter column dcr drop default;
alter table public.scorecard_results alter column dsc_dpmo drop default;
alter table public.scorecard_results alter column lor_dpmo drop default;
alter table public.scorecard_results alter column pod drop default;
alter table public.scorecard_results alter column cc drop default;
alter table public.scorecard_results alter column cdf_dpmo drop default;
