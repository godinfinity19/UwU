-- ============================================================================
-- 0056: a link between two rows stays inside one organization (W-333, MASTER-PLAN §10 "tenant-safe references").
--
-- A run names its connection, a publication its run and its account, a job its video. Each of these was a key on the
-- parent's `id` alone: Postgres let a row of one organization hang from another's parent, and only the server's code
-- kept them apart. Now each is a key on `(id, org_id)`, as 0032 and the tables after it were born with:
--   · a parent answers for the pair, which is unique because its `id` is;
--   · a link asks for both. What a parent's deletion does is what it did: its rows go with it, or let go of it, or
--     refuse it. A row that lets go empties the link alone (`set null (run_id)`) and stays its organization's;
--   · the five links Postgres searched a whole table for when their parent went have an index. The two others that had
--     none are found by the pair, which `automations_once` and `idx_publications_org_run` begin with.
-- Left as they are: the first product's tables, closed to every role since 0018, and the links to a person
-- (`created_by` and its like), who belongs to no organization.
--
-- No row changes. One that crosses stops the migration by its link's name with nothing applied, and
-- `supabase/checks/before-0056.sql` counts them beforehand.
--
-- The tables are held while their rows are checked: under a second for 360,000 made-up rows on PostgreSQL 17.6, and as
-- long to undo. A lock that is not free within five seconds ends it with nothing applied, instead of queueing everybody
-- behind it: it may simply run again. A build from before it works with it: the server has always written the
-- organization beside the link, and no read joins two tables through a key. `set null (column)` needs Postgres 15.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   alter table public.automation_jobs
--     drop constraint automation_jobs_automation, drop constraint automation_jobs_burn_run,
--     drop constraint automation_jobs_install, drop constraint automation_jobs_run,
--     drop constraint automation_jobs_video,
--     add constraint automation_jobs_automation_id_fkey
--       foreign key (automation_id) references public.automations (id) on delete cascade,
--     add constraint automation_jobs_burn_run_id_fkey
--       foreign key (burn_run_id) references public.workflow_runs (id) on delete set null,
--     add constraint automation_jobs_install_id_fkey
--       foreign key (install_id) references public.workflow_installs (id) on delete cascade,
--     add constraint automation_jobs_run_id_fkey
--       foreign key (run_id) references public.workflow_runs (id) on delete set null,
--     add constraint automation_jobs_video_row_id_fkey
--       foreign key (video_row_id) references public.channel_videos (id) on delete cascade;
--   alter table public.automations
--     drop constraint automations_install, drop constraint automations_source,
--     add constraint automations_install_id_fkey
--       foreign key (install_id) references public.workflow_installs (id) on delete cascade,
--     add constraint automations_source_id_fkey
--       foreign key (source_id) references public.source_channels (id) on delete cascade;
--   alter table public.channel_videos
--     drop constraint channel_videos_run, drop constraint channel_videos_source,
--     add constraint channel_videos_run_id_fkey
--       foreign key (run_id) references public.workflow_runs (id) on delete set null,
--     add constraint channel_videos_source_id_fkey
--       foreign key (source_id) references public.source_channels (id) on delete cascade;
--   alter table public.clip_drafts
--     drop constraint clip_drafts_job, drop constraint clip_drafts_run,
--     add constraint clip_drafts_job_id_fkey
--       foreign key (job_id) references public.automation_jobs (id) on delete set null,
--     add constraint clip_drafts_run_id_fkey
--       foreign key (run_id) references public.workflow_runs (id) on delete cascade;
--   alter table public.managed_servers
--     drop constraint managed_servers_connection,
--     add constraint managed_servers_connection_id_fkey
--       foreign key (connection_id) references public.engine_connections (id) on delete set null;
--   alter table public.ops_allocations
--     drop constraint ops_allocations_server,
--     add constraint ops_allocations_server_id_fkey
--       foreign key (server_id) references public.managed_servers (id) on delete restrict;
--   alter table public.ops_dispatches
--     drop constraint ops_dispatches_intent,
--     add constraint ops_dispatches_intent_id_fkey
--       foreign key (intent_id) references public.ops_intents (id) on delete restrict;
--   alter table public.publications
--     drop constraint publications_account, drop constraint publications_run,
--     add constraint publications_account_id_fkey
--       foreign key (account_id) references public.publishing_accounts (id) on delete cascade,
--     add constraint publications_run_id_fkey
--       foreign key (run_id) references public.workflow_runs (id) on delete cascade;
--   alter table public.publishing_accounts
--     drop constraint publishing_accounts_parent,
--     add constraint publishing_accounts_parent_id_fkey
--       foreign key (parent_id) references public.publishing_accounts (id) on delete cascade;
--   alter table public.source_channels
--     drop constraint source_channels_account,
--     add constraint source_channels_account_id_fkey
--       foreign key (account_id) references public.publishing_accounts (id) on delete cascade;
--   alter table public.workflow_installs
--     drop constraint workflow_installs_connection,
--     add constraint workflow_installs_connection_id_fkey
--       foreign key (connection_id) references public.engine_connections (id) on delete cascade;
--   alter table public.workflow_runs
--     drop constraint workflow_runs_connection, drop constraint workflow_runs_install,
--     add constraint workflow_runs_connection_id_fkey
--       foreign key (connection_id) references public.engine_connections (id) on delete cascade,
--     add constraint workflow_runs_install_id_fkey
--       foreign key (install_id) references public.workflow_installs (id) on delete set null;
--   drop index public.automation_jobs_tenant, public.automations_tenant, public.channel_videos_tenant,
--     public.engine_connections_tenant, public.managed_servers_tenant, public.ops_intents_tenant,
--     public.publishing_accounts_tenant, public.source_channels_tenant, public.workflow_installs_tenant,
--     public.workflow_runs_tenant, public.idx_automation_jobs_burn_run, public.idx_automation_jobs_run,
--     public.idx_automation_jobs_video, public.idx_managed_servers_connection, public.idx_ops_agents_server;
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

-- ── a parent answers for its row and its organization ────────────────

create unique index if not exists automation_jobs_tenant on public.automation_jobs (id, org_id);
create unique index if not exists automations_tenant on public.automations (id, org_id);
create unique index if not exists channel_videos_tenant on public.channel_videos (id, org_id);
create unique index if not exists engine_connections_tenant on public.engine_connections (id, org_id);
create unique index if not exists managed_servers_tenant on public.managed_servers (id, org_id);
create unique index if not exists ops_intents_tenant on public.ops_intents (id, org_id);
create unique index if not exists publishing_accounts_tenant on public.publishing_accounts (id, org_id);
create unique index if not exists source_channels_tenant on public.source_channels (id, org_id);
create unique index if not exists workflow_installs_tenant on public.workflow_installs (id, org_id);
create unique index if not exists workflow_runs_tenant on public.workflow_runs (id, org_id);

-- ── a link asks for both ─────────────────────────────────────────────

alter table public.workflow_installs
  drop constraint if exists workflow_installs_connection_id_fkey,
  drop constraint if exists workflow_installs_connection,
  add constraint workflow_installs_connection
    foreign key (connection_id, org_id) references public.engine_connections (id, org_id) on delete cascade;

alter table public.workflow_runs
  drop constraint if exists workflow_runs_connection_id_fkey,
  drop constraint if exists workflow_runs_connection,
  drop constraint if exists workflow_runs_install_id_fkey,
  drop constraint if exists workflow_runs_install,
  add constraint workflow_runs_connection
    foreign key (connection_id, org_id) references public.engine_connections (id, org_id) on delete cascade,
  add constraint workflow_runs_install
    foreign key (install_id, org_id) references public.workflow_installs (id, org_id) on delete set null (install_id);

alter table public.publishing_accounts
  drop constraint if exists publishing_accounts_parent_id_fkey,
  drop constraint if exists publishing_accounts_parent,
  add constraint publishing_accounts_parent
    foreign key (parent_id, org_id) references public.publishing_accounts (id, org_id) on delete cascade;

alter table public.publications
  drop constraint if exists publications_account_id_fkey,
  drop constraint if exists publications_account,
  drop constraint if exists publications_run_id_fkey,
  drop constraint if exists publications_run,
  add constraint publications_account
    foreign key (account_id, org_id) references public.publishing_accounts (id, org_id) on delete cascade,
  add constraint publications_run
    foreign key (run_id, org_id) references public.workflow_runs (id, org_id) on delete cascade;

alter table public.source_channels
  drop constraint if exists source_channels_account_id_fkey,
  drop constraint if exists source_channels_account,
  add constraint source_channels_account
    foreign key (account_id, org_id) references public.publishing_accounts (id, org_id) on delete cascade;

alter table public.channel_videos
  drop constraint if exists channel_videos_run_id_fkey,
  drop constraint if exists channel_videos_run,
  drop constraint if exists channel_videos_source_id_fkey,
  drop constraint if exists channel_videos_source,
  add constraint channel_videos_run
    foreign key (run_id, org_id) references public.workflow_runs (id, org_id) on delete set null (run_id),
  add constraint channel_videos_source
    foreign key (source_id, org_id) references public.source_channels (id, org_id) on delete cascade;

alter table public.automations
  drop constraint if exists automations_install_id_fkey,
  drop constraint if exists automations_install,
  drop constraint if exists automations_source_id_fkey,
  drop constraint if exists automations_source,
  add constraint automations_install
    foreign key (install_id, org_id) references public.workflow_installs (id, org_id) on delete cascade,
  add constraint automations_source
    foreign key (source_id, org_id) references public.source_channels (id, org_id) on delete cascade;

alter table public.automation_jobs
  drop constraint if exists automation_jobs_automation_id_fkey,
  drop constraint if exists automation_jobs_automation,
  drop constraint if exists automation_jobs_burn_run_id_fkey,
  drop constraint if exists automation_jobs_burn_run,
  drop constraint if exists automation_jobs_install_id_fkey,
  drop constraint if exists automation_jobs_install,
  drop constraint if exists automation_jobs_run_id_fkey,
  drop constraint if exists automation_jobs_run,
  drop constraint if exists automation_jobs_video_row_id_fkey,
  drop constraint if exists automation_jobs_video,
  add constraint automation_jobs_automation
    foreign key (automation_id, org_id) references public.automations (id, org_id) on delete cascade,
  add constraint automation_jobs_burn_run
    foreign key (burn_run_id, org_id) references public.workflow_runs (id, org_id) on delete set null (burn_run_id),
  add constraint automation_jobs_install
    foreign key (install_id, org_id) references public.workflow_installs (id, org_id) on delete cascade,
  add constraint automation_jobs_run
    foreign key (run_id, org_id) references public.workflow_runs (id, org_id) on delete set null (run_id),
  add constraint automation_jobs_video
    foreign key (video_row_id, org_id) references public.channel_videos (id, org_id) on delete cascade;

alter table public.clip_drafts
  drop constraint if exists clip_drafts_job_id_fkey,
  drop constraint if exists clip_drafts_job,
  drop constraint if exists clip_drafts_run_id_fkey,
  drop constraint if exists clip_drafts_run,
  add constraint clip_drafts_job
    foreign key (job_id, org_id) references public.automation_jobs (id, org_id) on delete set null (job_id),
  add constraint clip_drafts_run
    foreign key (run_id, org_id) references public.workflow_runs (id, org_id) on delete cascade;

alter table public.managed_servers
  drop constraint if exists managed_servers_connection_id_fkey,
  drop constraint if exists managed_servers_connection,
  add constraint managed_servers_connection
    foreign key (connection_id, org_id) references public.engine_connections (id, org_id)
    on delete set null (connection_id);

alter table public.ops_allocations
  drop constraint if exists ops_allocations_server_id_fkey,
  drop constraint if exists ops_allocations_server,
  add constraint ops_allocations_server
    foreign key (server_id, org_id) references public.managed_servers (id, org_id) on delete restrict;

alter table public.ops_dispatches
  drop constraint if exists ops_dispatches_intent_id_fkey,
  drop constraint if exists ops_dispatches_intent,
  add constraint ops_dispatches_intent
    foreign key (intent_id, org_id) references public.ops_intents (id, org_id) on delete restrict;

-- ── a parent that goes finds its rows by an index ────────────────────

create index if not exists idx_automation_jobs_burn_run on public.automation_jobs (burn_run_id)
  where burn_run_id is not null;
create index if not exists idx_automation_jobs_run on public.automation_jobs (run_id) where run_id is not null;
create index if not exists idx_automation_jobs_video on public.automation_jobs (video_row_id)
  where video_row_id is not null;
create index if not exists idx_managed_servers_connection on public.managed_servers (connection_id)
  where connection_id is not null;
create index if not exists idx_ops_agents_server on public.ops_agents (server_id);

commit;
