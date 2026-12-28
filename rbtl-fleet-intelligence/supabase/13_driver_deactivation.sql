-- Records when and why a driver was deactivated on the Driver Roster page. Safe to run more than once.
alter table public.ops_drivers add column if not exists deactivated_at timestamptz;
alter table public.ops_drivers add column if not exists deactivation_reason text;
