-- ════════════════════════════════════════════════════════════════════════════
--  0028 — full automation's source: the channel watched, its videos kept, and
--          the automation set on it (ISSUES PRD-31, ADR-139 amendment #3)
--
--  source_channels  a YouTube channel an organisation connected and chose as a
--                   source: the publishing account it is read through, its
--                   uploads list, where reading that list stopped, when its
--                   first page was last asked for, and until when one request
--                   holds the right to ask YouTube for the next page (so two
--                   members scrolling at once ask once). The watch's WebSub lease and
--                   secret are kept here too (the secret as an AES-256-GCM
--                   envelope, app/src/lib/crypto/encryption.ts).
--  channel_videos    each video of that channel, once (unique on the channel and
--                   the video's id), so a refresh, a double press or two open
--                   tabs never list one twice: its public id, title,
--                   publication time and what decides whether it is worked on.
--                   `list_key` is the publication instant as toISOString writes
--                   it and the id, so the list's order (newest first, the id
--                   breaking a tie) is one text order and a page's cursor one value.
--                   It is also the one truth of "already worked on": the run
--                   made of it, and when. Nothing of a video's content is kept.
--  automations      what full automation does with a source, per install and
--                   per kind of run (clips, or stories for StoryX): the choices
--                   and destinations in `settings`, whether it is on, and the
--                   person's statement that the channel's videos are theirs to
--                   reuse (who, when, which version of the text, ADR-114 #7,
--                   PRD-31 answer 6). An automation is on only with a source
--                   and that statement. `last_slot_at` is the latest time one
--                   of its publications was set for, so one timeline runs
--                   across videos.
--  automation_jobs  one video worked on by one automation, once (unique on the
--                   two): the step it is at, the run that makes it and the
--                   burn of its hook lines, its attempts, when it moves next,
--                   who holds it, and our word for why it stopped. Never a word
--                   a writer wrote (ADR-138).
--
--  No client role reads or writes any of them: every read and write is a
--  server action that checks the capability first and filters by organisation,
--  or the Worker's minute, which scopes every step by the row's own
--  organisation (ADR-066, ADR-068, ADR-117). Row-level security is on with no
--  policy, so a grant added by mistake still opens nothing. The service role
--  reads and writes all four under either default privilege Supabase has
--  (app/src/test/sql/default-privileges.test.ts).
--
--  Each JSON check wraps its test in coalesce: a missing member makes the
--  comparison NULL, and a CHECK lets a NULL through as if it were true
--  (ISSUES CL-113).
--
--  Undo: drop table public.automation_jobs; drop table public.automations; drop table public.channel_videos;
--        drop table public.source_channels;
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── source_channels ──────────────────────────────────────────────────────────

create table if not exists public.source_channels (
  id                        uuid primary key default gen_random_uuid(),
  org_id                    uuid not null references public.organizations(id) on delete cascade,
  account_id                uuid not null references public.publishing_accounts(id) on delete cascade,
  channel_id                text not null,
  uploads_playlist          text not null,
  next_page_token           text,
  list_complete             boolean not null default false,
  first_page_at             timestamptz,
  reading_until             timestamptz,
  websub_secret_ciphertext  text,
  websub_lease_until        timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint source_channels_channel_shape check (channel_id ~ '^UC[A-Za-z0-9_-]{22}$'),
  constraint source_channels_playlist_shape check (uploads_playlist ~ '^[A-Za-z0-9_-]{2,64}$'),
  constraint source_channels_page_token_shape check (next_page_token is null or next_page_token ~ '^[A-Za-z0-9_-]{1,128}$'),
  constraint source_channels_once unique (org_id, account_id)
);

create index if not exists idx_source_channels_account on public.source_channels (account_id);
create index if not exists idx_source_channels_channel on public.source_channels (channel_id);

drop trigger if exists trg_set_updated_at on public.source_channels;
create trigger trg_set_updated_at
  before update on public.source_channels
  for each row execute function public.set_updated_at();

comment on table public.source_channels is
  'A YouTube channel chosen as full automation''s source: the account it is read through, its uploads list, where reading stopped, and the watch''s lease. WebSub secret stored as an AES-256-GCM envelope.';

-- ── channel_videos ────────────────────────────────────────────────────────────

create table if not exists public.channel_videos (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  source_id      uuid not null references public.source_channels(id) on delete cascade,
  video_id       text not null,
  title          text not null default '',
  published_at   timestamptz not null,
  list_key       text not null,
  seconds        integer,
  privacy        text,
  upload_status  text,
  live           text,
  eligibility    text,
  facts_at       timestamptz,
  state          text not null default 'listed' check (state in ('listed', 'removed')),
  run_id         uuid references public.workflow_runs(id) on delete set null,
  worked_at      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint channel_videos_video_shape check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  -- the instant as toISOString writes it and the id, so text order is the list's order and a cursor is one value
  constraint channel_videos_list_key_shape check (
    list_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z\|[A-Za-z0-9_-]{11}$'
    and split_part(list_key, '|', 2) = video_id
  ),
  constraint channel_videos_title_len check (char_length(title) <= 300),
  constraint channel_videos_seconds_range check (seconds is null or seconds >= 0),
  constraint channel_videos_privacy_word check (privacy is null or privacy in ('public', 'unlisted', 'private', 'other')),
  constraint channel_videos_upload_word check (upload_status is null or upload_status in ('uploaded', 'processed', 'failed', 'rejected', 'deleted', 'other')),
  constraint channel_videos_live_word check (live is null or live in ('none', 'live', 'upcoming', 'other')),
  constraint channel_videos_eligibility_word check (eligibility is null or eligibility in ('eligible', 'short', 'live', 'not-public', 'not-ready', 'gone')),
  constraint channel_videos_once unique (source_id, video_id)
);

-- the list's own order: newest publication first, the video's id breaking a tie, read through one key
create index if not exists idx_channel_videos_order on public.channel_videos (org_id, source_id, list_key desc);
create index if not exists idx_channel_videos_run on public.channel_videos (run_id);

drop trigger if exists trg_set_updated_at on public.channel_videos;
create trigger trg_set_updated_at
  before update on public.channel_videos
  for each row execute function public.set_updated_at();

comment on table public.channel_videos is
  'Each video of a source channel, once: its public id, title, publication time and what decides whether it is worked on, and the run made of it. Never the video itself.';

-- ── automations ──────────────────────────────────────────────────────────────

create table if not exists public.automations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  install_id      uuid not null references public.workflow_installs(id) on delete cascade,
  source_id       uuid references public.source_channels(id) on delete cascade,
  format          text not null check (format in ('clips', 'stories')),
  settings        jsonb not null default '{"v": 1}'::jsonb,
  enabled         boolean not null default false,
  rights_by       uuid references auth.users(id) on delete set null,
  rights_at       timestamptz,
  rights_version  text,
  enabled_at      timestamptz,
  last_slot_at    timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint automations_settings_shape check (
    jsonb_typeof(settings) = 'object'
    and coalesce(jsonb_typeof(settings -> 'v') = 'number', false)
    and pg_column_size(settings) <= 8192
  ),
  constraint automations_rights_version_len check (rights_version is null or char_length(rights_version) <= 40),
  constraint automations_on_needs_source_and_rights check (
    not enabled or (source_id is not null and rights_at is not null and rights_version is not null)
  ),
  constraint automations_once unique (org_id, install_id, format)
);

create index if not exists idx_automations_source on public.automations (source_id);
create index if not exists idx_automations_enabled on public.automations (enabled) where enabled;

drop trigger if exists trg_set_updated_at on public.automations;
create trigger trg_set_updated_at
  before update on public.automations
  for each row execute function public.set_updated_at();

comment on table public.automations is
  'Full automation set on a source, per install and per kind of run: its choices and destinations, whether it is on, and the statement that the channel''s videos are the organisation''s to reuse.';
comment on column public.automations.last_slot_at is
  'The latest time a publication of this automation was set for: the next video''s first one comes a gap after it, so one timeline runs across videos.';

-- ── automation_jobs ──────────────────────────────────────────────────────────

create table if not exists public.automation_jobs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  automation_id  uuid not null references public.automations(id) on delete cascade,
  video_row_id   uuid not null references public.channel_videos(id) on delete cascade,
  step           text not null default 'start'
                   check (step in ('start', 'make', 'write', 'burn', 'schedule', 'done', 'failed')),
  run_id         uuid references public.workflow_runs(id) on delete set null,
  burn_run_id    uuid references public.workflow_runs(id) on delete set null,
  attempts       smallint not null default 0 check (attempts between 0 and 100),
  next_at        timestamptz not null default now(),
  claimed_until  timestamptz,
  last_error     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint automation_jobs_error_len check (last_error is null or char_length(last_error) <= 400),
  constraint automation_jobs_once unique (automation_id, video_row_id)
);

create index if not exists idx_automation_jobs_due on public.automation_jobs (next_at) where step not in ('done', 'failed');
create index if not exists idx_automation_jobs_org on public.automation_jobs (org_id, automation_id);

drop trigger if exists trg_set_updated_at on public.automation_jobs;
create trigger trg_set_updated_at
  before update on public.automation_jobs
  for each row execute function public.set_updated_at();

comment on table public.automation_jobs is
  'One video worked on by one automation, once: the step it is at, its runs, its attempts, when it moves next, and our word for why it stopped. Never a word a writer wrote.';

-- ── the server's only ────────────────────────────────────────────────────────

alter table public.source_channels enable row level security;
alter table public.channel_videos enable row level security;
alter table public.automations enable row level security;
alter table public.automation_jobs enable row level security;

revoke all on public.source_channels from anon, authenticated;
revoke all on public.channel_videos from anon, authenticated;
revoke all on public.automations from anon, authenticated;
revoke all on public.automation_jobs from anon, authenticated;

grant select, insert, update, delete on public.source_channels to service_role;
grant select, insert, update, delete on public.channel_videos to service_role;
grant select, insert, update, delete on public.automations to service_role;
grant select, insert, update, delete on public.automation_jobs to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name in ('source_channels', 'channel_videos', 'automations', 'automation_jobs')
--     group by 1, 2 order by 1, 2;
--    -- expect: service_role with DELETE, INSERT, SELECT, UPDATE (and nothing for anon or authenticated)
--
--    select relname, relrowsecurity from pg_class
--     where relname in ('source_channels', 'channel_videos', 'automations', 'automation_jobs');
--    -- expect: all true
-- ════════════════════════════════════════════════════════════════════════════
