-- ═══════════════════════════════════════════════════════════
--  Run this BEFORE 0056 (a link between two rows stays inside one organization, W-333). It changes nothing, so the
--  agent's read-only connection runs it too. It counts the rows that hang from another organization's parent: the first
--  answer must be 0, or 0056 stops at the first of those links with nothing applied. The second names them.
--  Proven on a real Postgres: app/src/test/sql/tenant-links.test.ts.
-- ═══════════════════════════════════════════════════════════
with crossing (link, rows) as (
  select 'automation_jobs.automation_id', count(*) from public.automation_jobs c
    join public.automations p on p.id = c.automation_id where p.org_id is distinct from c.org_id
  union all select 'automation_jobs.burn_run_id', count(*) from public.automation_jobs c
    join public.workflow_runs p on p.id = c.burn_run_id where p.org_id is distinct from c.org_id
  union all select 'automation_jobs.install_id', count(*) from public.automation_jobs c
    join public.workflow_installs p on p.id = c.install_id where p.org_id is distinct from c.org_id
  union all select 'automation_jobs.run_id', count(*) from public.automation_jobs c
    join public.workflow_runs p on p.id = c.run_id where p.org_id is distinct from c.org_id
  union all select 'automation_jobs.video_row_id', count(*) from public.automation_jobs c
    join public.channel_videos p on p.id = c.video_row_id where p.org_id is distinct from c.org_id
  union all select 'automations.install_id', count(*) from public.automations c
    join public.workflow_installs p on p.id = c.install_id where p.org_id is distinct from c.org_id
  union all select 'automations.source_id', count(*) from public.automations c
    join public.source_channels p on p.id = c.source_id where p.org_id is distinct from c.org_id
  union all select 'channel_videos.run_id', count(*) from public.channel_videos c
    join public.workflow_runs p on p.id = c.run_id where p.org_id is distinct from c.org_id
  union all select 'channel_videos.source_id', count(*) from public.channel_videos c
    join public.source_channels p on p.id = c.source_id where p.org_id is distinct from c.org_id
  union all select 'clip_drafts.job_id', count(*) from public.clip_drafts c
    join public.automation_jobs p on p.id = c.job_id where p.org_id is distinct from c.org_id
  union all select 'clip_drafts.run_id', count(*) from public.clip_drafts c
    join public.workflow_runs p on p.id = c.run_id where p.org_id is distinct from c.org_id
  union all select 'managed_servers.connection_id', count(*) from public.managed_servers c
    join public.engine_connections p on p.id = c.connection_id where p.org_id is distinct from c.org_id
  union all select 'ops_allocations.server_id', count(*) from public.ops_allocations c
    join public.managed_servers p on p.id = c.server_id where p.org_id is distinct from c.org_id
  union all select 'ops_dispatches.intent_id', count(*) from public.ops_dispatches c
    join public.ops_intents p on p.id = c.intent_id where p.org_id is distinct from c.org_id
  union all select 'publications.account_id', count(*) from public.publications c
    join public.publishing_accounts p on p.id = c.account_id where p.org_id is distinct from c.org_id
  union all select 'publications.run_id', count(*) from public.publications c
    join public.workflow_runs p on p.id = c.run_id where p.org_id is distinct from c.org_id
  union all select 'publishing_accounts.parent_id', count(*) from public.publishing_accounts c
    join public.publishing_accounts p on p.id = c.parent_id where p.org_id is distinct from c.org_id
  union all select 'source_channels.account_id', count(*) from public.source_channels c
    join public.publishing_accounts p on p.id = c.account_id where p.org_id is distinct from c.org_id
  union all select 'workflow_installs.connection_id', count(*) from public.workflow_installs c
    join public.engine_connections p on p.id = c.connection_id where p.org_id is distinct from c.org_id
  union all select 'workflow_runs.connection_id', count(*) from public.workflow_runs c
    join public.engine_connections p on p.id = c.connection_id where p.org_id is distinct from c.org_id
  union all select 'workflow_runs.install_id', count(*) from public.workflow_runs c
    join public.workflow_installs p on p.id = c.install_id where p.org_id is distinct from c.org_id
)
select
  sum(rows)::int as "rows 0056 would refuse",
  string_agg(link || ' (' || rows || ')', ', ' order by link) filter (where rows > 0) as "their links"
from crossing;
