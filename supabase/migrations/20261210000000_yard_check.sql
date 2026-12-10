-- Yard Check: rate each book-mailer household's yard from the air, then build the printer's mail list.
-- Household names and addresses are NOT in this repository (it is public). They are imported into
-- yard_households from a private CSV (see YARD-CHECK.md) and only staff with Yard Check access can read them.

-- Who may use Yard Check: admins, plus any staff member with yard_check turned on.
alter table public.staff add column if not exists yard_check boolean not null default false;

create or replace function public.can_yard() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where lower(email) = my_email() and active and (role = 'admin' or yard_check))
$$;

-- One row per household in a drop: mailed (role 1), control group (role 0, never mailed) or bench (role 2, next in line).
create table public.yard_households (
  id           text primary key,            -- address slug, e.g. 9101-Chippewa-Rd-44141
  drop_no      int  not null,
  letter       text not null check (letter in ('O','S','N','C')),  -- New Owner, Settling In, Neighbor, Core
  role         smallint not null check (role in (0,1,2)),
  site         text not null,
  community    text,
  zip          text,
  value        int,
  est_project  int,
  sqft         int,
  built        int,
  score        int,
  near_street  text,                        -- nearest New Vista project street (Neighbor letter)
  mail_name    text,
  mail_street  text,
  mail_city    text,
  mail_state   text,
  mail_zip     text,
  imported_at  timestamptz not null default now()
);
create index yard_households_drop on public.yard_households (drop_no);

create table public.yard_reviews (
  household_id text primary key references public.yard_households(id) on delete cascade,
  drop_no      int  not null,
  flags        jsonb not null default '{}'::jsonb,
  verdict      text not null default '' check (verdict in ('','good','mid','low','unsure')),
  listing      text not null default '' check (listing in ('','sale','pending')),
  listed_on    date,
  note         text not null default '',
  by_staff     uuid references public.staff(id),
  updated_at   timestamptz not null default now()
);
create index yard_reviews_drop on public.yard_reviews (drop_no);

-- Every printer file that was downloaded, with exactly who was in it.
create table public.yard_mailings (
  id         bigint generated always as identity primary key,
  drop_no    int not null,
  built_at   timestamptz not null default now(),
  by_staff   uuid references public.staff(id),
  book_count int not null,
  mailed     text[] not null,
  removed    text[] not null default '{}',
  added      text[] not null default '{}',
  held       text[] not null default '{}'
);

-- Drops and their book counts, for the drop picker (runs as the caller, so the read rule still applies).
create or replace function public.yard_drops() returns table (drop_no int, books bigint)
language sql stable as $$
  select drop_no, count(*) filter (where role = 1) from yard_households group by drop_no order by drop_no
$$;

alter table public.yard_households enable row level security;
alter table public.yard_reviews    enable row level security;
alter table public.yard_mailings   enable row level security;

create policy yard_households_read  on public.yard_households for select using (can_yard());
create policy yard_households_admin on public.yard_households for all using (is_admin()) with check (is_admin());
create policy yard_reviews_all      on public.yard_reviews    for all using (can_yard()) with check (can_yard());
create policy yard_mailings_read    on public.yard_mailings   for select using (can_yard());
create policy yard_mailings_insert  on public.yard_mailings   for insert with check (can_yard());
