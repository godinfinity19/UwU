-- ============================================================================
-- 0049: a person's grant to export their own videos from Google, and each export made under it.
--
-- Google's Data Portability API hands a person's public YouTube videos over as an archive, after a consent of its own
-- that lasts 30 or 180 days (developers.google.com/data-portability, read 2026-12-24). Two tables keep what that takes:
--
--   portability_grants   the consent a person gave for one YouTube channel of an organization: its tokens as
--                        AES-256-GCM envelopes (app/src/lib/crypto/encryption.ts), and when Google ends it. It stands
--                        apart from the channel's row in `publishing_accounts`, by design with no key between the two:
--                        each may be disconnected and the other stays. It names the channel because the consent's one
--                        scope says nothing of whose account answered. It goes with the person who gave it.
--   portability_exports  each export asked for under a grant: when, how it stands, how often it was tried again, when
--                        its signed addresses end (they are sealed too: whoever holds one reads the videos), and when
--                        Google may be asked for the next. `asked` is wanted and not accepted by Google yet.
--                        `held_until` is one worker's turn to call Google for it, so two never call for the same step.
--
-- One export at a time runs under a grant, held by a unique index: of two that ask at the same moment one is written,
-- and the other uses it. A finished export keeps serving its videos while a later one is made.
-- What to do next with a record is decided in app/src/lib/portability/next-step.ts.
--
-- No client role reads or writes either table; every read and write is the server's, filtered by organization
-- (ADR-066, ADR-068). Row-level security is on with no policy, so a grant added by mistake still opens nothing.
--
-- Expand only: two tables nothing reads yet. It needs nothing of 0032 to 0048.
-- Undo: drop table public.portability_exports; drop table public.portability_grants;
-- ============================================================================

begin;

-- ── the grant ────────────────────────────────────────────────────────────────

create table if not exists public.portability_grants (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id) on delete cascade,
  channel_id          text not null,
  granted_by          uuid not null references auth.users(id) on delete cascade,
  token_ciphertext    text not null,
  token_expires_at    timestamptz not null,
  refresh_ciphertext  text not null,
  grant_ends_at       timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint portability_grants_channel_shape check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  constraint portability_grants_once unique (org_id, channel_id),
  -- what an export's key refers to, so an export is never written under another organization's grant
  constraint portability_grants_of_org unique (id, org_id)
);

create index if not exists idx_portability_grants_person on public.portability_grants (granted_by);

drop trigger if exists trg_set_updated_at on public.portability_grants;
create trigger trg_set_updated_at
  before update on public.portability_grants
  for each row execute function public.set_updated_at();

comment on table public.portability_grants is
  'A person''s consent to export one channel''s public videos from Google, apart from the YouTube connection. Tokens stored as AES-256-GCM envelopes; decrypted server-side only.';
comment on column public.portability_grants.grant_ends_at is
  'When Google ends the grant, as its last token answer said; null when it named no end.';

-- ── its exports ──────────────────────────────────────────────────────────────

create table if not exists public.portability_exports (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references public.organizations(id) on delete cascade,
  grant_id              uuid not null,
  state                 text not null default 'asked'
                          check (state in ('asked', 'in-progress', 'complete', 'failed', 'cancelled')),
  job_id                text,
  job_at                timestamptz,
  asked_at              timestamptz not null default now(),
  checked_at            timestamptz,
  tries                 smallint not null default 0,
  next_start_at         timestamptz not null default now(),
  held_until            timestamptz,
  addresses_ciphertext  text,
  addresses_end_at      timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint portability_exports_grant foreign key (grant_id, org_id)
    references public.portability_grants (id, org_id) on delete cascade,
  -- Google tries a failed export again three times at most
  constraint portability_exports_tries_range check (tries between 0 and 3),
  constraint portability_exports_job_len check (job_id is null or char_length(job_id) between 1 and 256),
  constraint portability_exports_job_whole check ((job_id is null) = (job_at is null)),
  constraint portability_exports_runs_as_a_job check (state not in ('in-progress', 'complete') or job_id is not null),
  constraint portability_exports_addresses_whole check ((addresses_ciphertext is null) = (addresses_end_at is null)),
  constraint portability_exports_addresses_when_complete check ((state = 'complete') = (addresses_ciphertext is not null))
);

create unique index if not exists portability_exports_one_running
  on public.portability_exports (grant_id)
  where state in ('asked', 'in-progress');
create index if not exists idx_portability_exports_latest on public.portability_exports (grant_id, created_at desc);
create index if not exists idx_portability_exports_org on public.portability_exports (org_id);

drop trigger if exists trg_set_updated_at on public.portability_exports;
create trigger trg_set_updated_at
  before update on public.portability_exports
  for each row execute function public.set_updated_at();

comment on table public.portability_exports is
  'Each export asked of Google under a grant: its job, how it stands, its tries, when its addresses end and when the next may start. One runs at a time per grant. Signed addresses stored as an AES-256-GCM envelope.';
comment on column public.portability_exports.asked_at is
  'When Google was asked to start it (the first ask, if one went unanswered): a video made public later is taken not to be in it.';
comment on column public.portability_exports.next_start_at is
  'Before Google accepted it, when it may be asked to start it; after, when the next export may be asked for.';
comment on column public.portability_exports.held_until is
  'Until when one worker holds the right to call Google for it.';

-- ── the server's only ────────────────────────────────────────────────────────

alter table public.portability_grants enable row level security;
alter table public.portability_exports enable row level security;

revoke all on public.portability_grants from anon, authenticated;
revoke all on public.portability_exports from anon, authenticated;

grant select, insert, update, delete on public.portability_grants to service_role;
grant select, insert, update, delete on public.portability_exports to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name in ('portability_grants', 'portability_exports')
--     group by 1, 2 order by 1, 2;
--    -- expect: service_role with DELETE, INSERT, SELECT, UPDATE (and nothing for anon or authenticated)
--
--    select relname, relrowsecurity from pg_class where relname in ('portability_grants', 'portability_exports');
--    -- expect: both true
-- ════════════════════════════════════════════════════════════════════════════
