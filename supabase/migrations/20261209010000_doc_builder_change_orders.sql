-- Document Builder: change orders. Safe to run again.
-- Lets staff save a client setup for change orders, and stores the approval wording.

alter table public.doc_presets drop constraint if exists doc_presets_doc_type_check;
alter table public.doc_presets add constraint doc_presets_doc_type_check
  check (doc_type in ('invoice','proposal','changeorder','workorder','statement'));

insert into public.app_settings (key, value) values
('doc_co_terms', '"By signing below, the Client authorizes this change to the original agreement. The scope and price above are added to the work already agreed; all other terms of the original agreement stay the same. Work on this change begins once New Vista receives this signed approval."')
on conflict (key) do nothing;
