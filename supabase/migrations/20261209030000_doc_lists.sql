-- Document Builder: which services show a detailed item list, per proposal / change order.
-- Safe to run again.
create table if not exists public.doc_opp_settings (
  opportunity_id  bigint primary key,
  lists           jsonb not null default '{}',   -- { "<service id>": true | false }
  updated_by      text,
  updated_at      timestamptz not null default now()
);
alter table public.doc_opp_settings enable row level security;
drop policy if exists opp_settings_staff on public.doc_opp_settings;
create policy opp_settings_staff on public.doc_opp_settings for all
  using (public.my_staff_id() is not null)
  with check (public.my_staff_id() is not null);
