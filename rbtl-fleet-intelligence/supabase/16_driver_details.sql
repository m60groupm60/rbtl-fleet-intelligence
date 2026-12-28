-- Driver Details page: nickname, Active / Inactive / Offboarded status, and when/why a driver was deactivated. Safe to run more than once.
alter table public.ops_drivers add column if not exists nickname text;
alter table public.ops_drivers add column if not exists status text;
alter table public.ops_drivers add column if not exists deactivated_at timestamptz;
alter table public.ops_drivers add column if not exists deactivation_reason text;
update public.ops_drivers set status = case when active then 'active' else 'inactive' end where status is null;
