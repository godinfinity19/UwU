import 'server-only';

import { isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
import type { AutomationJobRow, AutomationRow, ChannelVideoRow, SourceChannelRow } from '@/types/db';

import { FIRST_PAGE_EVERY_MS, isRecheckDue, listSource, PENDING_ELIGIBILITY, recheckPending } from './sources';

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
 *
 * A video uploaded as a draft is kept as not public, and the list never describes a kept video again; so before the
 * new videos get their jobs, each minute asks YouTube again about the drafts, premieres and unprocessed uploads of the
 * watched sources whose facts are due (`recheckPending`), and one made public since becomes a video the automation
 * takes, published at the moment it went public (BUG-44).
 *
 * The minute's few places are for every organisation, so a source or a job that cannot move holds none of them
 * (BUG-77): a channel whose sign-in has ended is not asked about until a person signs in again, a source YouTube
 * refuses goes to the back of the line, and one that breaks is told and passed.
 *
 * While a YouTube video is made from its owner's file (`YOUTUBE_TAKES`), the conductor stops every automatic job
 * before it starts, so nothing a look would find is used: the minute then looks at no source, asks about no waiting
 * video and gives no video a job, and YouTube is asked for nothing. The jobs made before still come due, and each
 * ends with its reason. Whoever opens the automatic way decides what the automations turned on before it take up
 * (`W-298`): as it stands, each would get a job for every video published since it was turned on.
 */

/** The most sources one minute looks at, the least recently read first; the rest go first next minute. */
export const LOOKS_PER_MINUTE = 5;
/** The most sources whose waiting videos one minute asks about again, the least recently read first. */
export const RECHECKS_PER_MINUTE = 5;
/** The most waiting videos one minute reads to find the sources due a recheck. */
const PENDING_READ = 500;
/** The most jobs one minute names, the oldest due first. */
export const DUE_PER_MINUTE = 25;
/** The most due jobs it reads to find them: one a delivery still holds takes no place from the jobs behind it. */
const DUE_READ = 100;
/** The most videos one automation is given jobs for in one minute. */
const NEW_JOBS_PER_AUTOMATION = 10;
/**
 * The most turned-on automations one minute reads: in id order after the last one served, starting over after the
 * last (W-216), so each of N automations is served at least every ceil(N / 200) minutes.
 */
export const AUTOMATIONS_READ = 200;

export type DueJob = { readonly org: string; readonly id: string };
export type AutomationPlan = {
  readonly looked: number;
  /** How many waiting videos were found public since they were last asked about. */
  readonly rechecked: number;
  readonly queued: number;
  readonly due: readonly DueJob[];
};

/** The one row of `automation_watch` (migration 0032). */
const WATCH_ROW = 1;

type Enabled = Pick<AutomationRow, 'id' | 'org_id' | 'source_id' | 'enabled_at'>;
type Source = Pick<SourceChannelRow, 'id' | 'org_id' | 'account_id' | 'first_page_at' | 'updated_at'>;

/** The minute's plan: sources looked at, waiting videos asked about again, new videos given jobs, and the due jobs named. */
export async function planAutomation(nowMs: number): Promise<AutomationPlan | Failure> {
  const watched = YOUTUBE_TAKES === 'owner-file' ? NOTHING_WATCHED : await watchSources(nowMs);
  if (isFailure(watched)) return watched;
  const due = await dueJobs(nowMs);
  if (isFailure(due)) return due;
  return { ...watched, due };
}

type Watched = Pick<AutomationPlan, 'looked' | 'rechecked' | 'queued'>;
const NOTHING_WATCHED: Watched = { looked: 0, rechecked: 0, queued: 0 };

/** The sources looked at, their waiting videos asked about again, and the new videos given their jobs. */
async function watchSources(nowMs: number): Promise<Watched | Failure> {
  const automations = await enabledAutomations();
  if (isFailure(automations)) return automations;
  const sources = await readableSources(automations);
  const looked = await lookAtSources(sources, nowMs);
  const rechecked = await recheckSources(sources, nowMs);
  let queued = 0;
  for (const automation of automations) queued += await queueNewVideos(automation);
  await rememberLastServed(automations);
  return { looked, rechecked, queued };
}

/** This minute's turned-on automations: those after the last one served, then from the first to fill the minute. */
async function enabledAutomations(): Promise<Enabled[] | Failure> {
  const lastServed = await readLastServed();
  const after = await readEnabled({ after: lastServed, limit: AUTOMATIONS_READ });
  if (isFailure(after) || after.length === AUTOMATIONS_READ || lastServed === null) return after;
  const fromFirst = await readEnabled({ upTo: lastServed, limit: AUTOMATIONS_READ - after.length });
  if (isFailure(fromFirst)) return fromFirst;
  return [...after, ...fromFirst];
}

async function readEnabled(range: { after?: string | null; upTo?: string; limit: number }): Promise<Enabled[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the watch serves every organisation; each automation is then worked within its own
  let query = admin.from('automations').select('id, org_id, source_id, enabled_at').eq('enabled', true);
  if (range.after) query = query.gt('id', range.after);
  if (range.upTo) query = query.lte('id', range.upTo);
  const { data, error } = await query.order('id', { ascending: true }).limit(range.limit);
  if (error) return readFailed('the automation', 'automations', error);
  return (data ?? []) as Enabled[];
}

/** The id of the last automation a minute served, or null to start from the first; a failed read starts there too. */
async function readLastServed(): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — one row for every organisation: where the minute stopped
  const { data, error } = await admin.from('automation_watch').select('last_id').eq('id', WATCH_ROW).maybeSingle();
  if (error) console.warn(`[automation] where the watch stopped could not be read, so it starts from the first: ${error.code ?? ''} ${error.message}`);
  return (data as { last_id: string } | null)?.last_id ?? null;
}

/**
 * Keep the last automation this minute served, once its work is done: a minute stopped halfway serves the same ones
 * again, which makes no job twice. The last served is the last of the minute's list, whether or not it started over.
 */
async function rememberLastServed(automations: readonly Enabled[]): Promise<void> {
  const last = automations.at(-1);
  if (last === undefined) return;
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — one row for every organisation: where the minute stopped
  const { error } = await admin.from('automation_watch').upsert({ id: WATCH_ROW, last_id: last.id, moved_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) console.warn(`[automation] where the watch stopped could not be kept, so the next minute reads the same automations: ${error.code ?? ''} ${error.message}`);
}

/**
 * The sources this minute's automations watch whose channel can be read, the least recently read first: every read,
 * whatever came of it, moves the source's `updated_at` (`takeReading`), so one YouTube refuses goes behind the others.
 * A channel whose sign-in has ended is left out: only a person can cure it, and asking would find nothing.
 */
async function readableSources(automations: readonly Enabled[]): Promise<Source[]> {
  const watched = new Set(automations.map((automation) => `${automation.org_id}|${automation.source_id}`));
  const sourceIds = [...new Set(automations.map((automation) => automation.source_id).filter((id): id is string => id !== null))];
  if (sourceIds.length === 0) return [];
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the sources of the turned-on automations, in every organisation; each is then read within its own
  const { data, error } = await admin.from('source_channels').select('id, org_id, account_id, first_page_at, updated_at').in('id', sourceIds);
  if (error) {
    console.warn(`[automation] the sources could not be read: ${error.code ?? ''} ${error.message}`);
    return [];
  }
  const sources = ((data ?? []) as Source[]).filter((source) => watched.has(`${source.org_id}|${source.id}`));
  if (sources.length === 0) return [];
  // nosemgrep: no-admin-client-query-without-org-filter — which of these sources' own accounts are still signed in; nothing else of them is read
  const accounts = await admin.from('publishing_accounts').select('id').in('id', [...new Set(sources.map((source) => source.account_id))]).eq('status', 'connected');
  if (accounts.error) {
    console.warn(`[automation] the sources' accounts could not be read: ${accounts.error.code ?? ''} ${accounts.error.message}`);
    return [];
  }
  const connected = new Set(((accounts.data ?? []) as { id: string }[]).map((account) => account.id));
  return sources.filter((source) => connected.has(source.account_id)).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
}

/** Look at the first page of the sources whose look is older than six hours; how many were read. */
async function lookAtSources(sources: readonly Source[], nowMs: number): Promise<number> {
  const stale = sources.filter((source) => source.first_page_at === null || nowMs - Date.parse(source.first_page_at) >= FIRST_PAGE_EVERY_MS);
  // no silent cap: a minute that left sources for the next says so
  if (stale.length > LOOKS_PER_MINUTE) console.warn(`[automation] the minute looked at ${LOOKS_PER_MINUTE} of ${stale.length} sources due a look; the rest go first next minute`);
  return eachInTurn(stale.slice(0, LOOKS_PER_MINUTE), 'look', async (source) => {
    const listed = await listSource(source.org_id, source.id, null, nowMs);
    return isFailure(listed) ? listed : 1;
  });
}

/** The sum of what came of each source in its turn: one that fails, or breaks, is told and never stops the others. */
async function eachInTurn(sources: readonly Source[], op: 'look' | 'recheck', work: (source: Source) => Promise<number | Failure>): Promise<number> {
  let sum = 0;
  for (const source of sources) {
    try {
      const came = await work(source);
      if (typeof came === 'number') sum += came;
      else console.warn(`[automation] the minute's ${op} of source ${source.id} came to nothing: ${came.key}`);
    } catch (error) {
      reportServerTrouble('minute.failed', `[automation] the minute's ${op} of source ${source.id} broke; the others go on`, 'error', { lane: 'automation', op }, { cause: error });
    }
  }
  return sum;
}

type Waiting = Pick<ChannelVideoRow, 'org_id' | 'source_id' | 'published_at' | 'facts_at'>;

/**
 * Ask YouTube again about the waiting videos of the watched sources whose facts are due, a few sources a minute; how
 * many were found public.
 */
async function recheckSources(sources: readonly Source[], nowMs: number): Promise<number> {
  if (sources.length === 0) return 0;
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the waiting videos of the watched sources, in every organisation; each source is then asked about within its own
  const { data, error } = await admin
    .from('channel_videos')
    .select('org_id, source_id, published_at, facts_at')
    .in('source_id', sources.map((source) => source.id))
    .in('eligibility', [...PENDING_ELIGIBILITY])
    .eq('state', 'listed')
    .is('run_id', null)
    .order('facts_at', { ascending: true })
    .limit(PENDING_READ);
  if (error) {
    console.warn(`[automation] the waiting videos could not be read: ${error.code ?? ''} ${error.message}`);
    return 0;
  }
  const waiting = new Set(((data ?? []) as Waiting[]).filter((row) => isRecheckDue(row, nowMs)).map((row) => `${row.org_id}|${row.source_id}`));
  const due = sources.filter((source) => waiting.has(`${source.org_id}|${source.id}`));
  // no silent cap: a minute that left sources for the next says so
  if (due.length > RECHECKS_PER_MINUTE) console.warn(`[automation] the minute asked again about ${RECHECKS_PER_MINUTE} of ${due.length} sources with waiting videos due; the rest go next minute`);
  return eachInTurn(due.slice(0, RECHECKS_PER_MINUTE), 'recheck', (source) => recheckPending(source.org_id, source.id, nowMs));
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
    console.warn(`[automation] the videos of automation ${automation.id} could not be read: ${error.code ?? ''} ${error.message}`);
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
    console.warn(`[automation] jobs of automation ${automation.id} could not be made: ${saveFailed(writeError).key}`);
    return 0;
  }
  return count ?? 0;
}

async function dueJobs(nowMs: number): Promise<DueJob[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the due jobs of every organisation; each is then claimed and moved within its own
  const { data, error } = await admin
    .from('automation_jobs')
    .select('id, org_id, claimed_until')
    .in('step', ['start', 'make', 'write', 'burn', 'schedule'])
    .lte('next_at', new Date(nowMs).toISOString())
    .order('next_at', { ascending: true })
    .limit(DUE_READ);
  if (error) return readFailed('the automation', 'automation_jobs', error);
  return ((data ?? []) as Pick<AutomationJobRow, 'id' | 'org_id' | 'claimed_until'>[])
    .filter((row) => !row.claimed_until || Date.parse(row.claimed_until) <= nowMs)
    .slice(0, DUE_PER_MINUTE)
    .map((row) => ({ org: row.org_id, id: row.id }));
}
