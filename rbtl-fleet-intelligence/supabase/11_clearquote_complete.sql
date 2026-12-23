-- "All vans checked" alert: sent once a day, as soon as every assigned van has a completed ClearQuote daily check. Safe to run more than once.
alter table public.clearquote_alert_settings add column if not exists complete_enabled boolean not null default false;
alter table public.clearquote_alert_settings add column if not exists complete_message text not null default E'✅ *ALL CLEARQUOTE INSPECTIONS COMPLETE* ✅\n\nAll {total} vans have completed their ClearQuote check today ({date}).\n\nThe last one was completed at {time}.';
alter table public.clearquote_alert_settings add column if not exists complete_sent_date date;
alter table public.clearquote_alert_settings add column if not exists complete_sent_at timestamptz;
