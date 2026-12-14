-- Yard Check: aerial pre-screen read for each household.
-- D = looks done (pool, patio, outdoor living visible), O = looks like an opportunity,
-- U = can't tell, '' = not screened. A first read only; the staff verdict decides.
alter table yard_households
  add column if not exists aerial text not null default ''
  check (aerial in ('', 'D', 'O', 'U'));
