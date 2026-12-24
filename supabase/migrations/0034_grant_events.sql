-- ============================================================================
-- 0034: the record of grant events, from which an organization's rights are folded (ADR-189, V6 slice 5, W-222).
--
-- Who may use which product is a fold over these events in the order they were recorded (`lib/entitlements/grants.ts`,
-- ADR-184 and ADR-185): a grant, a change of its terms, a revoke. The fold decides; the database is the last guard
-- that what it folds holds:
--   · an event's key is recorded once, whatever the organization: a delivery that comes twice is one event, and the
--     server compares the second with the first to answer a repeat or a conflict;
--   · a grant id is granted once, whatever the organization, since a provider's subscription id is one namespace;
--     changes and revokes may name it as often as they come;
--   · grants come from the test source only, until a paid source's migration widens the check;
--   · nothing recorded is changed or erased, by the server either, so a refund or a withdrawal leaves its record; an
--     organization with events cannot be deleted.
--
-- Who holds it: the server writes it through its own code (`lib/entitlements/store.ts`), which parses every event
-- first; it inserts and reads, by organization, but for one question a grant id asks of every organization before an
-- event is recorded: whether another organization's events name it, which shows a misrouted event. No key a page or
-- the anonymous visitor holds reaches the table.
--
-- Expand only: nothing reads or writes it until the first grant is issued, and nothing issues one yet.
-- Undo:
--   drop table public.grant_events;
-- ============================================================================

begin;

create table if not exists public.grant_events (
  id           bigint generated always as identity primary key,
  key          text not null check (char_length(key) between 1 and 200),
  org_id       uuid not null references public.organizations (id) on delete restrict,
  grant_id     text not null check (char_length(grant_id) between 1 and 200),
  kind         text not null check (kind in ('granted', 'changed', 'revoked')),
  -- the rest of the event, by kind: a grant's products, allowance, source and end; a change's moment and terms; a
  -- revoke's reason
  body         jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 4096),
  recorded_at  timestamptz not null default now(),
  constraint grant_events_key unique (key),
  constraint grant_events_known_source check (kind <> 'granted' or coalesce(body ->> 'source' = 'test', false))
);

create unique index if not exists grant_events_one_grant on public.grant_events (grant_id) where kind = 'granted';

-- one organization's events in the order they were recorded: the fold's one read
create index if not exists idx_grant_events_org_order on public.grant_events (org_id, id);

-- whether another organization's events name a grant, asked before every event is recorded
create index if not exists idx_grant_events_grant on public.grant_events (grant_id);

comment on table public.grant_events is
  'Grant events, as recorded and never changed: an organization''s rights are folded from them in the order of id.';

alter table public.grant_events enable row level security;

revoke all on public.grant_events from anon, authenticated, service_role;
grant select, insert on public.grant_events to service_role;

commit;
