-- New Vista: e-signing for the Document Builder.
-- Each "Review & sign" link is one row here, holding a locked copy of the document as it was sent.
-- Run once in Supabase: SQL Editor -> paste -> Run. Safe to run again.

create table if not exists public.doc_signings (
  id              uuid primary key default gen_random_uuid(),
  token           text not null unique,            -- the secret in the client's link
  kind            text not null check (kind in ('proposal','changeorder')),
  opportunity_id  bigint,
  number          text not null,                   -- Aspire number shown on the document
  title           text not null default '',
  client_name     text not null default '',
  brand           jsonb not null default '{}',     -- name, legal, phone, web, logo, color
  sent_by_email   text not null,
  sent_by_name    text not null default '',
  sent_to         text[] not null default '{}',
  sent_at         timestamptz not null default now(),
  html_snapshot   text not null,                   -- the document exactly as sent
  css_snapshot    text not null,
  doc_hash        text not null,                   -- SHA-256 of html + css, printed on the signed copy
  optional        jsonb not null default '[]',     -- add-ons the client may tick: [{id, name, amount}]
  base_total      numeric,
  status          text not null default 'sent' check (status in ('sent','opened','signed','void')),
  opened_at       timestamptz,
  signed_at       timestamptz,
  signer_name     text,
  signer_email    text,
  signer_ip       text,
  signer_ua       text,
  consent_text    text,
  chosen_optional jsonb,
  signed_total    numeric,
  signed_pdf_path text
);
create index if not exists doc_signings_lookup on public.doc_signings (kind, number, sent_at desc);

alter table public.doc_signings enable row level security;

-- Staff can see signing status. Only the server (doc-send, doc-sign) creates and changes rows.
drop policy if exists signings_staff_read on public.doc_signings;
create policy signings_staff_read on public.doc_signings for select
  using (public.my_staff_id() is not null);

-- Signed copies (PDF). Private: staff open them through short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signed-docs', 'signed-docs', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;

drop policy if exists signed_docs_staff_read on storage.objects;
create policy signed_docs_staff_read on storage.objects for select
  using (bucket_id = 'signed-docs' and public.my_staff_id() is not null);

-- Who hears about a signature, besides the rep who sent it. Admins edit this in the builder (Settings).
insert into public.app_settings (key, value)
select 'doc_sign_alerts', coalesce(jsonb_agg(lower(email)), '[]'::jsonb)
from public.staff where active and name ilike 'jana%'
on conflict (key) do nothing;
