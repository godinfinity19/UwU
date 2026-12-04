-- ════════════════════════════════════════════════════════════════════════════
--  0030 — an account's face, and how fresh what we keep of it is (YouTube API
--          Services review, 2026-12-04)
--
--  publishing_accounts gains three columns:
--    · picture_url   the address of a YouTube channel's picture, as channels.list
--                    names it (snippet.thumbnails), so a connected channel is
--                    shown by its picture, its name and its handle wherever it is
--                    acted for (YouTube's policies: "API Clients must clearly
--                    identify the YouTube channel ... associated with any request
--                    that requires user authorization"). Only an https address on
--                    one of the two hosts YouTube serves channel pictures from is
--                    kept (app/src/lib/publishing/account-picture-url.ts holds the
--                    same rule), and only the control plane reads it: a page asks
--                    the account's picture route, never the platform.
--    · identity_at   when the account's name, handle and picture were last read
--                    from its platform. YouTube's policies (III.E.4) let a client
--                    keep such data no longer than 30 days unless it is read
--                    again, so a channel's identity is to be read again before
--                    then (the Worker's freshness pass, not built yet: ISSUES
--                    W-150). Set on every connection; the rows already kept take
--                    their connection time.
--    · error_since   when the account's sign-in last stopped being accepted by its
--                    platform (status 'error'), null while it works. A sign-in that
--                    cannot be renewed for long enough has what is kept of its
--                    channel deleted (YouTube's policies: delete the data of users
--                    whose tokens cannot be refreshed, within 30 days).
--
--  No grant changes: publishing_accounts stays the server's only (0020).
--
--  Undo: alter table public.publishing_accounts drop column picture_url, drop column identity_at, drop column error_since;
-- ════════════════════════════════════════════════════════════════════════════

begin;

alter table public.publishing_accounts
  add column if not exists picture_url text,
  add column if not exists identity_at timestamptz,
  add column if not exists error_since timestamptz;

alter table public.publishing_accounts drop constraint if exists publishing_accounts_picture_shape;
alter table public.publishing_accounts add constraint publishing_accounts_picture_shape check (
  picture_url is null
  or (char_length(picture_url) <= 600 and picture_url ~ '^https://yt3\.(ggpht|googleusercontent)\.com/')
);

update public.publishing_accounts set identity_at = connected_at where identity_at is null;
update public.publishing_accounts set error_since = updated_at where status = 'error' and error_since is null;

comment on column public.publishing_accounts.picture_url is
  'A YouTube channel''s picture address (channels.list snippet.thumbnails), on YouTube''s picture hosts only; read by the control plane alone.';
comment on column public.publishing_accounts.identity_at is
  'When the account''s name, handle and picture were last read from its platform; read again before 30 days (YouTube policies III.E.4).';
comment on column public.publishing_accounts.error_since is
  'When the account''s sign-in stopped being accepted (status error); null while it works.';

-- the Worker's freshness pass (ISSUES W-150) will find the channels to read again, and the ones to forget, through these
create index if not exists idx_publishing_accounts_identity on public.publishing_accounts (platform, identity_at);
create index if not exists idx_publishing_accounts_error_since on public.publishing_accounts (error_since) where error_since is not null;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select column_name, data_type from information_schema.columns
--     where table_schema = 'public' and table_name = 'publishing_accounts'
--       and column_name in ('picture_url', 'identity_at', 'error_since');
--    -- expect: three rows (text, timestamp with time zone, timestamp with time zone)
--
--    select count(*) from public.publishing_accounts where identity_at is null;
--    -- expect: 0
--
--    select grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name = 'publishing_accounts' group by 1;
--    -- expect: service_role (and postgres) only, as before
-- ════════════════════════════════════════════════════════════════════════════
