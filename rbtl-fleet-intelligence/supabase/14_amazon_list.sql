-- Adds the extra details from Amazon's full delivery-associates list (onboarding state and status reason). Safe to run more than once.
alter table public.amazon_roster add column if not exists reason_code text;
alter table public.amazon_roster add column if not exists onboarding_state text;
