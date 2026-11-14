-- ════════════════════════════════════════════════════════════════════════════
--  0020 — where a clip is published, and what was published (ADR-108)
--
--  publishing_accounts  a destination an organisation connected: a Facebook
--                       Page, or the Instagram professional account linked to
--                       it, today; the platforms that follow use the same row.
--                       Its token is an AES-256-GCM envelope written by
--                       app/src/lib/crypto/encryption.ts and decrypted on the
--                       server for the one call that needs it. An Instagram
--                       account publishes with its Page's token, so it hangs
--                       from the Page's row and goes when the Page goes.
--  publications         one clip sent to one destination, unique on the two,
--                       so a clip is never published twice to one account (a
--                       failed one is tried again in the same row). Its status,
--                       the platform's ids and link, and the words sent; never
--                       the video.
--
--  No client role reads or writes either table: a token is a credential, and
--  every read and write is a server action that checks the capability first
--  and filters by organisation (ADR-066, ADR-068). Row-level security is on
--  with no policy, so a grant added by mistake still opens nothing. The
--  service role reads and writes both under either default privilege Supabase
--  has (app/src/test/sql/default-privileges.test.ts).
--
--  Undo: drop table public.publications; drop table public.publishing_accounts;
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── publishing_accounts ──────────────────────────────────────────────────────

create table if not exists public.publishing_accounts (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  platform          text not null check (platform in ('facebook', 'instagram')),
  external_id       text not null,
  name              text not null default '',
  handle            text,
  parent_id         uuid references public.publishing_accounts(id) on delete cascade,
  token_ciphertext  text not null,
  token_expires_at  timestamptz,
  status            text not null default 'connected' check (status in ('connected', 'error')),
  last_error        text,
  connected_by      uuid references auth.users(id) on delete set null,
  connected_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint publishing_accounts_external_id_shape check (external_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  constraint publishing_accounts_name_len check (char_length(name) <= 200),
  constraint publishing_accounts_handle_len check (handle is null or char_length(handle) <= 100),
  constraint publishing_accounts_error_len check (last_error is null or char_length(last_error) <= 400),
  constraint publishing_accounts_instagram_has_page check (platform <> 'instagram' or parent_id is not null),
  constraint publishing_accounts_unique unique (org_id, platform, external_id)
);

create index if not exists idx_publishing_accounts_org on public.publishing_accounts (org_id, platform);
create index if not exists idx_publishing_accounts_parent on public.publishing_accounts (parent_id);

drop trigger if exists trg_set_updated_at on public.publishing_accounts;
create trigger trg_set_updated_at
  before update on public.publishing_accounts
  for each row execute function public.set_updated_at();

comment on table public.publishing_accounts is
  'A destination an organisation connected (a Facebook Page, or the Instagram account linked to it). Token stored as an AES-256-GCM envelope; decrypted server-side only.';

-- ── publications ─────────────────────────────────────────────────────────────

create table if not exists public.publications (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  account_id    uuid not null references public.publishing_accounts(id) on delete cascade,
  run_id        uuid not null references public.workflow_runs(id) on delete cascade,
  clip_number   smallint not null check (clip_number between 1 and 9),
  status        text not null default 'uploading'
                  check (status in ('uploading', 'processing', 'published', 'draft', 'failed')),
  external_id   text,
  container_id  text,
  permalink     text,
  caption       text not null default '',
  error         text,
  published_by  uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz,
  constraint publications_caption_len check (char_length(caption) <= 2200),
  constraint publications_error_len check (error is null or char_length(error) <= 400),
  constraint publications_ids_shape check (
    (external_id is null or external_id ~ '^[A-Za-z0-9_-]{1,128}$')
    and (container_id is null or container_id ~ '^[A-Za-z0-9_-]{1,128}$')
  ),
  constraint publications_permalink_https check (permalink is null or permalink ~* '^https://'),
  constraint publications_once unique (account_id, run_id, clip_number)
);

create index if not exists idx_publications_org_run on public.publications (org_id, run_id);
create index if not exists idx_publications_account on public.publications (account_id);

drop trigger if exists trg_set_updated_at on public.publications;
create trigger trg_set_updated_at
  before update on public.publications
  for each row execute function public.set_updated_at();

comment on table public.publications is
  'One clip sent to one destination: its status, the platform ids and link, and the words sent. Never the video.';

-- ── the server's only ────────────────────────────────────────────────────────

alter table public.publishing_accounts enable row level security;
alter table public.publications enable row level security;

revoke all on public.publishing_accounts from anon, authenticated;
revoke all on public.publications from anon, authenticated;

grant select, insert, update, delete on public.publishing_accounts to service_role;
grant select, insert, update, delete on public.publications to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name in ('publishing_accounts', 'publications')
--     group by 1, 2 order by 1, 2;
--    -- expect: service_role with DELETE, INSERT, SELECT, UPDATE (and nothing for anon or authenticated)
--
--    select relname, relrowsecurity from pg_class
--     where relname in ('publishing_accounts', 'publications');
--    -- expect: both true
-- ════════════════════════════════════════════════════════════════════════════
