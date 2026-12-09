-- New Vista: Document Builder (web/builder/)
-- Adds saved client setups and the editable wording for proposals.
-- Run once in Supabase: SQL Editor -> paste -> Run. Safe to run again.

-- ---------------------------------------------------------------------------
-- Saved setups: "bill Third Federal like this". One row per client + document type.
-- client_key is Aspire's billing company or contact, e.g. 'company:812' or 'contact:4410'.
-- ---------------------------------------------------------------------------
create table if not exists public.doc_presets (
  client_key   text not null,
  doc_type     text not null check (doc_type in ('invoice','proposal','workorder','statement')),
  client_name  text not null default '',
  style        text not null check (style in ('corp','res')),
  sections     jsonb not null default '[]',
  updated_by   text,
  updated_at   timestamptz not null default now(),
  primary key (client_key, doc_type)
);

alter table public.doc_presets enable row level security;

-- Any active staff member can read and save client setups.
drop policy if exists presets_staff on public.doc_presets;
create policy presets_staff on public.doc_presets for all
  using (public.my_staff_id() is not null)
  with check (public.my_staff_id() is not null);

-- Staff can read the builder's wording and brand settings (admins edit them; see settings_admin).
drop policy if exists settings_doc_read on public.app_settings;
create policy settings_doc_read on public.app_settings for select
  using (key like 'doc\_%' and public.my_staff_id() is not null);

-- ---------------------------------------------------------------------------
-- Brand details printed on documents. Matched to Aspire's branch name.
-- Edit here or from the builder's Wording panel (admins).
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value) values
('doc_brands', '[
  {"key":"nv","match":"New Vista","name":"New Vista","legal":"New Vista Enterprises, Inc.","addr":"7558 Mayfield Road\nChesterland, OH 44026","phone":"(216) 291-1100","email":"ar@newvistaent.com","web":"www.newvistaent.com","color":"#B84A35","tint":"#F7ECE8","logo":"assets/logo/nv-horizontal.svg"},
  {"key":"ge","match":"Green Estates","name":"Green Estates","legal":"Great Lakes Snow and Ice Management, Inc. dba Green Estates","addr":"7558 Mayfield Road\nChesterland, OH 44026","phone":"(216) 291-1102","email":"ar@GreenEstatesCLE.com","web":"greenestatescle.com","color":"#007852","tint":"#E8F4EE","logo":"assets/logo/ge.png"},
  {"key":"dlc","match":"Dura","name":"Dura Lawn Care","legal":"Dura Lawn Care","addr":"7558 Mayfield Road\nChesterland, OH 44026","phone":"(216) 291-1242","email":"ar@goduralawn.com","web":"goduralawn.com","color":"#005655","tint":"#E6F1F0","logo":"assets/logo/dlc.png"}
]')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values
('doc_intro', '"New Vista designs and builds outdoor spaces that work as well as they look. Patios, walkways, walls, plantings and drainage, built with craft and built to last.\n\nHere’s the scope and investment for your project."')
on conflict (key) do nothing;

-- Proposal terms. Plain text: lines starting "## " are headings, "- " are bullets,
-- "**Label:** text" makes a bold lead-in. Blank line = new paragraph.
-- The full wording is loaded by the builder from web/builder/terms.txt the first time
-- an admin opens the Wording panel and saves; until then the builder uses that file.
