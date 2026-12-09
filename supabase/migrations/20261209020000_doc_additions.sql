-- Document Builder: plants and items added in the builder that aren't on the Aspire estimate.
-- Saved per proposal (Aspire opportunity) so every reprint keeps them. Display only: no prices.
-- Safe to run again.

create table if not exists public.doc_additions (
  id              uuid primary key default gen_random_uuid(),
  opportunity_id  bigint not null,
  service_id      bigint,
  service_name    text not null default '',
  name            text not null,
  qty             numeric not null default 1,
  unit            text not null default 'Each',
  added_by        text,
  created_at      timestamptz not null default now()
);
create index if not exists doc_additions_opp on public.doc_additions (opportunity_id);

alter table public.doc_additions enable row level security;
drop policy if exists additions_staff on public.doc_additions;
create policy additions_staff on public.doc_additions for all
  using (public.my_staff_id() is not null)
  with check (public.my_staff_id() is not null);
