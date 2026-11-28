import 'server-only';

import { isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AutomationRow, SourceChannelRow } from '@/types/db';

import { FIRST_PAGE_EVERY_MS, listSource } from './sources';

/**
 * ── Full automation's watch, the minute's half (PRD-31, ADR-139) ─────────────
 *
 * Each minute the Worker's cron asks for the automation's plan: every source with an automation turned on has its
 * first page looked at when it is older than six hours (the fallback look PRD-31 settled beside YouTube's
 * notifications), each turned-on automation gets a job for each video it should work on and has none, and the jobs
 * whose time has come are named for the queue, which hands each back to the conductor (`conductor.ts`).
 *
 * Which videos an automation works on (PRD-31 answer 2): when it is turned on, the newest video it takes that was
 * never worked on, and from then on every video it takes published since. A video is worked on once per automation
 * because a job is one row per automation and video, and once at all because the conductor leaves one a person
 * started. No person is present: the reads here run across organisations, and every step after them is scoped by the
 * row's own organisation.
 */

/** The most sources one minute looks at, the least recently looked at first; the rest go first next minute. */
export const LOOKS_PER_MINUTE = 5;
/** The most jobs one minute names, the oldest due first. */
export const DUE_PER_MINUTE = 25;
/** The most videos one automation is given jobs for in one minute. */
const NEW_JOBS_PER_AUTOMATION = 10;
/** The most enabled automations one minute reads. */
const AUTOMATIONS_READ = 200;

export type DueJob = { readonly org: string; readonly id: string };
export type AutomationPlan = { readonly looked: number; readonly queued: number; readonly due: readonly DueJob[] };

type Enabled = Pick<AutomationRow, 'id' | 'org_id' | 'source_id' | 'enabled_at'>;

/** The minute's plan: sources looked at, new videos given jobs, and the due jobs named. */
export async function planAutomation(nowMs: number): Promise<AutomationPlan | Failure> {
  const automations = await enabledAutomations();
  if (isFailure(automations)) return automations;
  const looked = await lookAtSources(automations, nowMs);
  let queued = 0;
  for (const automation of automations) queued += await queueNewVideos(automation);
  const due = await dueJobs(nowMs);
  if (isFailure(due)) return due;
  return { looked, queued, due };
}

async function enabledAutomations(): Promise<Enabled[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the watch serves every organisation; each automation is then worked within its own organisation
  const { data, error } = await admin.from('automations').select('id, org_id, source_id, enabled_at').eq('enabled', true).limit(AUTOMATIONS_READ);
  if (error) return readFailed('the automation', 'automations', error);
  return (data ?? []) as Enabled[];
}

/** Look at the first page of the sources whose look is older than six hours, the oldest first; how many were looked at. */
async function lookAtSources(automations: readonly Enabled[], nowMs: number): Promise<number> {
  const sourceIds = [...new Set(automations.map((automation) => automation.source_id).filter((id): id is string => id !== null))];
  if (sourceIds.length === 0) return 0;
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the sources of the turned-on automations, in every organisation; each is then read within its own
  const { data, error } = await admin.from('source_channels').select('id, org_id, first_page_at').in('id', sourceIds);
  if (error) {
    console.error(`[automation] the sources could not be read: ${error.code ?? ''} ${error.message}`);
    return 0;
  }
  const stale = ((data ?? []) as Pick<SourceChannelRow, 'id' | 'org_id' | 'first_page_at'>[])
    .filter((source) => source.first_page_at === null || nowMs - Date.parse(source.first_page_at) >= FIRST_PAGE_EVERY_MS)
    .sort((a, b) => (a.first_page_at ?? '').localeCompare(b.first_page_at ?? ''));
  const now = stale.slice(0, LOOKS_PER_MINUTE);
  // no silent cap: a minute that left sources for the next says so
  if (stale.length > now.length) console.warn(`[automation] the minute looked at ${now.length} of ${stale.length} sources due a look; the rest go first next minute`);
  for (const source of now) {
    const listed = await listSource(source.org_id, source.id, null, nowMs);
    if (isFailure(listed)) console.error(`[automation] source ${source.id} could not be looked at: ${listed.key}`);
  }
  return now.length;
}

/**
 * Give an automation a job for each video it should work on and has none: eligible, never worked on, and published
 * since it was turned on, or the newest such video. How many jobs were made.
 */
async function queueNewVideos(automation: Enabled): Promise<number> {
  if (automation.source_id === null) return 0;
  const admin = createSupabaseAdminClient();
  // the newest videos it takes, worked on or not: "the newest" is the channel's, never the newest one left
  const { data, error } = await admin
    .from('channel_videos')
    .select('id, published_at, run_id')
    .eq('org_id', automation.org_id)
    .eq('source_id', automation.source_id)
    .eq('eligibility', 'eligible')
    .eq('state', 'listed')
    .order('list_key', { ascending: false })
    .limit(NEW_JOBS_PER_AUTOMATION);
  if (error) {
    console.error(`[automation] the videos of automation ${automation.id} could not be read: ${error.code ?? ''} ${error.message}`);
    return 0;
  }
  const since = automation.enabled_at === null ? Number.POSITIVE_INFINITY : Date.parse(automation.enabled_at);
  const videos = (data ?? []) as { id: string; published_at: string; run_id: string | null }[];
  const chosen = videos.filter((video, index) => video.run_id === null && (index === 0 || Date.parse(video.published_at) >= since));
  if (chosen.length === 0) return 0;
  const rows = chosen.map((video) => ({ org_id: automation.org_id, automation_id: automation.id, video_row_id: video.id }));
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this automation's org_id
  const { error: writeError, count } = await admin
    .from('automation_jobs')
    .upsert(rows, { onConflict: 'automation_id,video_row_id', ignoreDuplicates: true, count: 'exact' });
  if (writeError) {
    console.error(`[automation] jobs of automation ${automation.id} could not be made: ${saveFailed(writeError).key}`);
    return 0;
  }
  return count ?? 0;
}

async function dueJobs(nowMs: number): Promise<DueJob[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the due jobs of every organisation; each is then claimed and moved within its own
  const { data, error } = await admin
    .from('automation_jobs')
    .select('id, org_id')
    .in('step', ['start', 'make', 'write', 'burn', 'schedule'])
    .lte('next_at', new Date(nowMs).toISOString())
    .order('next_at', { ascending: true })
    .limit(DUE_PER_MINUTE);
  if (error) return readFailed('the automation', 'automation_jobs', error);
  return ((data ?? []) as { id: string; org_id: string }[]).map((row) => ({ org: row.org_id, id: row.id }));
}
