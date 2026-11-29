-- ════════════════════════════════════════════════════════════════════════════
--  0029 — one pipeline, two triggers, and the drafts it prepares (phase 2 of
--          the owner's critique of 2026-11-29)
--
--  The owner's words: the only difference between a pasted link and full
--  automation is the loop at the start. So a job (automation_jobs) is one video
--  through the pipeline, whoever started it:
--    · trigger 'loop'    an automation found the video: the job belongs to the
--                        automation and the listed video, as 0028 made it;
--    · trigger 'manual'  a person pasted its link: the run is already started,
--                        so the job carries its install, that run and its own
--                        choices (`settings`), and is held once per run. The run
--                        is not asked of the row: a deleted run leaves its job
--                        with no run (`on delete set null`, which a loop job also
--                        needs, so its video is never worked on twice), and the
--                        conductor stops such a job (`auto.why.runGone`). The
--                        server creates a manual job with its run, always.
--
--  clip_drafts       one clip's publish request, prepared by the pipeline (the
--                    writer's words laid into each platform's fields, each
--                    platform's options set), once per clip of a run, waiting for
--                    a person's go ('ready'), sent ('sent'), or set aside
--                    ('discarded'). The request is the shape the publish window
--                    sends (lib/publishing/options/types.ts PublishRequest) and is
--                    read again with the server's own schema before anything is
--                    sent. `written` says whether the writer wrote its words or our
--                    plain words stood in; `sensitive` names what the writer's
--                    second reader found the clip touches (lib/editor/words.ts),
--                    which is why such a clip waits here instead of going out by
--                    itself.
--
--  No client role reads or writes either table: every read and write is a server
--  action that checks the capability first and filters by organisation, or the
--  Worker's minute, which scopes every step by the row's own organisation
--  (ADR-066, ADR-068, ADR-117). Row-level security is on with no policy.
--
--  Each JSON check wraps its test in coalesce: a missing member makes the
--  comparison NULL, and a CHECK lets a NULL through as if it were true
--  (ISSUES CL-113).
--
--  Undo: drop table public.clip_drafts;
--        drop index public.automation_jobs_manual_once;
--        alter table public.automation_jobs drop constraint automation_jobs_trigger_shape,
--          drop column settings, drop column install_id, drop column trigger;
--        alter table public.automation_jobs alter column automation_id set not null,
--          alter column video_row_id set not null;   -- only once no manual job is left
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── automation_jobs: a job of the loop or of a pasted link ───────────────────

alter table public.automation_jobs
  add column if not exists trigger text not null default 'loop',
  add column if not exists install_id uuid references public.workflow_installs(id) on delete cascade,
  add column if not exists settings jsonb;

alter table public.automation_jobs alter column automation_id drop not null;
alter table public.automation_jobs alter column video_row_id drop not null;

alter table public.automation_jobs drop constraint if exists automation_jobs_trigger_shape;
alter table public.automation_jobs add constraint automation_jobs_trigger_shape check (
  (trigger = 'loop' and automation_id is not null and video_row_id is not null)
  or (
    trigger = 'manual'
    and install_id is not null
    and settings is not null
    and coalesce(jsonb_typeof(settings) = 'object', false)
    and coalesce(jsonb_typeof(settings -> 'v') = 'number', false)
    and pg_column_size(settings) <= 8192
  )
);

-- a pasted link is worked on once, however often its start is delivered
create unique index if not exists automation_jobs_manual_once on public.automation_jobs (run_id) where trigger = 'manual';
create index if not exists idx_automation_jobs_install on public.automation_jobs (install_id) where install_id is not null;

comment on column public.automation_jobs.trigger is
  'What started the job: the loop of an automation, or a person''s pasted link. The only difference between the two paths.';
comment on column public.automation_jobs.settings is
  'A job started by hand carries its own choices (the destinations, how its clips go out); a job of the loop reads its automation''s.';

-- ── clip_drafts ──────────────────────────────────────────────────────────────

create table if not exists public.clip_drafts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  run_id      uuid not null references public.workflow_runs(id) on delete cascade,
  job_id      uuid references public.automation_jobs(id) on delete set null,
  clip        smallint not null,
  request     jsonb not null,
  written     boolean not null default false,
  sensitive   text[] not null default '{}',
  status      text not null default 'ready',
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint clip_drafts_clip_range check (clip between 1 and 9),
  constraint clip_drafts_status_word check (status in ('ready', 'sent', 'discarded')),
  constraint clip_drafts_request_shape check (
    coalesce(jsonb_typeof(request) = 'object', false) and pg_column_size(request) <= 32768
  ),
  constraint clip_drafts_sensitive_len check (cardinality(sensitive) <= 20),
  constraint clip_drafts_once unique (run_id, clip)
);

create index if not exists idx_clip_drafts_org_run on public.clip_drafts (org_id, run_id);
create index if not exists idx_clip_drafts_job on public.clip_drafts (job_id) where job_id is not null;

drop trigger if exists trg_set_updated_at on public.clip_drafts;
create trigger trg_set_updated_at
  before update on public.clip_drafts
  for each row execute function public.set_updated_at();

comment on table public.clip_drafts is
  'One clip''s publish request prepared by the pipeline, once per clip of a run, waiting for a person''s go. Read again with the server''s schema before it is sent.';

-- ── the server's only ────────────────────────────────────────────────────────

alter table public.clip_drafts enable row level security;
revoke all on public.clip_drafts from anon, authenticated;
grant select, insert, update, delete on public.clip_drafts to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name = 'clip_drafts'
--     group by 1 order by 1;
--    -- expect: service_role with DELETE, INSERT, SELECT, UPDATE (and nothing for anon or authenticated)
--
--    select relname, relrowsecurity from pg_class where relname = 'clip_drafts';
--    -- expect: true
--
--    select count(*) from public.automation_jobs where trigger <> 'loop';
--    -- expect: 0 right after the migration (every job before it came from the loop)
-- ════════════════════════════════════════════════════════════════════════════
