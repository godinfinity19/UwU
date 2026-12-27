import 'server-only';

import { isFailure } from '@/lib/action-result';
import { publishLive } from '@/lib/live/publish';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { forgetRunFacts, RUNS_PER_FORGET, type RunAsAsked } from '@/lib/publishing/accounts';
import { platformLogLine } from '@/lib/publishing/platform-error';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readVideoFacts, UPLOADS_PAGE_SIZE, type VideoFacts } from '@/lib/youtube/uploads';
import type { ChannelVideoRow, SourceChannelRow, WorkflowRunRow } from '@/types/db';

import { plainDraftsBefore, settleDraft } from './clip-drafts';
import { factsOf, releaseAfter, takeReading, tokenFor } from './sources';

/**
 * ── What YouTube told us, asked again or forgotten within 30 days ────────────
 *
 * YouTube's developer policies (III.E.4) let an app keep what it read from the API for 30 days unless it reads it
 * again (a channel's own name and picture are `publishing/identity.ts`'s). Each minute, in four parts, each of them
 * whatever became of the one before it:
 *   · the kept videos whose facts are 20 days old are asked about again, a few channels a minute and fifty videos of
 *     each, one `videos.list` call a channel. Channel by channel, so one with a long list cannot fill the minute, and
 *     the longest untouched first: taking and releasing a channel's reading touches its row, which sends it to the
 *     back. A video YouTube no longer returns is deleted, and the list's reading stays where it is, since there is
 *     nothing of that video to read again. A channel that is busy, signed out or failing is left for a later minute;
 *   · whatever still has facts 24 days old, for any reason, is deleted, and the lists it was on are read again from
 *     their first page when next opened;
 *   · a run started 24 days ago forgets the title, the channel and the owner record it was started with;
 *   · a draft that waited 24 days in our plain words, which carry its video's title, is set aside.
 * What is deleted here stays for up to five days in the copies of our database (`COPY_LIFE_MS`), and the policy names
 * no exception for copies: gone here at 24 days, it is gone everywhere at 29. The day left is what a stopped database
 * or a missed cron may cost before the policy is broken.
 *
 * No person is present: what is due is read across organisations, and every write is within the row's own.
 */

const DAY_MS = 24 * 60 * 60_000;
/** How old a video's facts are when YouTube is asked again: four days of tries before they are deleted. */
export const REREAD_AFTER_MS = 20 * DAY_MS;
/** How old anything YouTube told us may become in the live tables: with a copy's life, a day inside the policy's 30. */
export const DELETE_AFTER_MS = 24 * DAY_MS;
/** The most channels one minute asks about; the rest go first the next minute. */
export const SOURCES_PER_MINUTE = 3;
/** How long one minute may spend asking YouTube; what is left goes first the next minute. */
export const REREAD_BUDGET_MS = 10_000;
/** The most rows one read of what is past its age takes; the rest go the next minute. */
const AGED_PER_READ = 1000;
/** Videos deleted in one write: a hundred ids keep its address a few kilobytes long. */
const IDS_PER_WRITE = 100;
/** The most drafts one minute sets aside. */
const DRAFTS_PER_MINUTE = 100;

export type KeptFactsOptions = {
  /** the minute's instant, in milliseconds */
  readonly now: number;
  /** how long the minute may spend asking YouTube; `REREAD_BUDGET_MS` unless a test says otherwise */
  readonly budgetMs?: number;
  /** the clock the budget is read from; the tests pass their own */
  readonly clock?: () => number;
};

/** What the minute did: videos read again, videos YouTube no longer returns, videos past their age, runs and drafts. */
export type KeptFacts = { readonly reread: number; readonly gone: number; readonly aged: number; readonly runs: number; readonly drafts: number };

/** The minute's work. Never throws, so the scheduler's minute never loses its due publications to it. */
export async function keepFactsFresh(options: KeptFactsOptions): Promise<KeptFacts> {
  const { now, budgetMs = REREAD_BUDGET_MS, clock = Date.now } = options;
  const { reread, gone } = await attempt('asking again about kept videos', NOTHING_READ, () => rereadDue(now, budgetMs, clock));
  const aged = await attempt('deleting the videos past their age', 0, () => deleteAged(now));
  const runs = await attempt('forgetting what old runs were told', 0, () => forgetOldRuns(now));
  const drafts = await attempt('setting old drafts aside', 0, () => setOldDraftsAside(now));
  return { reread, gone, aged, runs, drafts };
}

/** One part of the minute; when it throws, why is told and the answer is `nothing`. */
async function attempt<T>(what: string, nothing: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    reportServerTrouble('automation.source', `[automation] ${what} failed; the next minute tries again`, 'error', { step: 'facts', why: 'thrown' }, { cause: error });
    return nothing;
  }
}

const iso = (ms: number): string => new Date(ms).toISOString();

type DbError = { readonly code?: string; readonly message: string };
/** A read or a write the database refused, told at its own door (`supabaseFetch`): the line says what the minute left for the next. */
const logFailure = (what: string, error: DbError): void => console.warn(`[automation] ${what}: ${error.code ?? ''} ${error.message}`);

// ── asked again ─────────────────────────────────────────────────────────────

type Reread = Pick<KeptFacts, 'reread' | 'gone'>;
const NOTHING_READ: Reread = { reread: 0, gone: 0 };

type Source = Pick<SourceChannelRow, 'id' | 'org_id' | 'account_id' | 'channel_id' | 'reading_until' | 'updated_at'>;
type DueVideo = Pick<ChannelVideoRow, 'id' | 'video_id'>;

/** The channels with videos due, asked about one after the other until the minute's turns or its time are spent. */
async function rereadDue(nowMs: number, budgetMs: number, clock: () => number): Promise<Reread> {
  const started = clock();
  let turns = 0;
  let total = NOTHING_READ;
  for (const source of await sourcesByTouch()) {
    if (turns === SOURCES_PER_MINUTE) break;
    if (clock() - started > budgetMs) {
      // no silent cap: a minute that left channels for the next says so
      console.warn('[automation] the minute’s time for asking again about kept videos is spent; the other channels go first next minute');
      break;
    }
    const due = await dueVideos(source, nowMs);
    if (due.length === 0) continue;
    turns += 1;
    const read = await attempt(`asking again about the videos of source ${source.id}`, NOTHING_READ, () => rereadSource(source, due, nowMs));
    total = { reread: total.reread + read.reread, gone: total.gone + read.gone };
  }
  return total;
}

/** Every organisation's source channels, the longest untouched first. */
async function sourcesByTouch(): Promise<Source[]> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the channels of every organisation; each is then asked about and written within its own
  const { data, error } = await admin.from('source_channels').select('id, org_id, account_id, channel_id, reading_until, updated_at').order('updated_at', { ascending: true });
  if (error) logFailure('the source channels could not be read', error);
  return (data ?? []) as Source[];
}

/** A channel's kept videos whose facts are due, the oldest read first, as many as one call describes. */
async function dueVideos(source: Source, nowMs: number): Promise<DueVideo[]> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('channel_videos')
    .select('id, video_id')
    .eq('org_id', source.org_id)
    .eq('source_id', source.id)
    .lt('facts_at', iso(nowMs - REREAD_AFTER_MS))
    .order('facts_at', { ascending: true })
    .limit(UPLOADS_PAGE_SIZE);
  if (error) logFailure(`the videos due of source ${source.id} could not be read`, error);
  return (data ?? []) as DueVideo[];
}

/** One channel's due videos asked about through its own sign-in, while this delivery holds its reading. */
async function rereadSource(source: Source, due: readonly DueVideo[], nowMs: number): Promise<Reread> {
  if (!(await takeReading(source.org_id, source, nowMs))) return NOTHING_READ;
  // the channel's sign-in, or why there is none: a failure's word is logged, a sign-in never
  const access = await tokenFor(source.org_id, source);
  if (typeof access !== 'string') {
    console.warn(`[automation] source ${source.id} could not be reached to ask again about its videos: ${access.key}`);
    return releaseAfter(source.org_id, source.id, {}, NOTHING_READ);
  }
  const described = await readVideoFacts(access, due.map((row) => row.video_id));
  if (!described.ok) {
    const line = `[automation] YouTube refused asking again about the videos of source ${source.id}: ${platformLogLine(described.error)}`;
    reportServerTrouble('automation.source', line, 'warning', { kind: described.error.kind });
    return releaseAfter(source.org_id, source.id, {}, NOTHING_READ);
  }
  return releaseAfter(source.org_id, source.id, {}, await keepAnswer(source, due, described.value, nowMs));
}

/** YouTube's answer kept: each video it returned as it is now, and the ones it did not return deleted. */
async function keepAnswer(source: Source, due: readonly DueVideo[], described: readonly VideoFacts[], nowMs: number): Promise<Reread> {
  const factsById = new Map(described.map((facts) => [facts.videoId, facts]));
  const admin = createSupabaseAdminClient();
  const kept = await inLanes(due, LANE_WIDTH, async (row) => {
    const facts = factsById.get(row.video_id);
    if (!facts) return false;
    const { error } = await admin.from('channel_videos').update(factsOf(row.video_id, facts, iso(nowMs))).eq('org_id', source.org_id).eq('id', row.id);
    if (error) logFailure(`the fresh facts of video row ${row.id} could not be kept`, error);
    return !error;
  });
  const gone = due.filter((row) => !factsById.has(row.video_id)).map((row) => row.id);
  return { reread: kept.filter(Boolean).length, gone: await deleteVideos(source.org_id, gone) };
}

/** Kept videos deleted by their ids within their organisation, a write at a time; how many were. */
async function deleteVideos(orgId: string, ids: readonly string[]): Promise<number> {
  const admin = createSupabaseAdminClient();
  let deleted = 0;
  for (let from = 0; from < ids.length; from += IDS_PER_WRITE) {
    const { data, error } = await admin.from('channel_videos').delete().eq('org_id', orgId).in('id', ids.slice(from, from + IDS_PER_WRITE)).select('id');
    if (error) logFailure('kept videos could not be deleted', error);
    deleted += (data ?? []).length;
  }
  return deleted;
}

// ── past their age ──────────────────────────────────────────────────────────

type AgedVideo = Pick<ChannelVideoRow, 'id' | 'org_id' | 'source_id'>;

/**
 * The videos past their age deleted, and the lists they were on read again when next opened; how many were deleted.
 * A list is told to start again before anything of it is deleted: a minute cut between the two then only has a list
 * read twice, never one marked as read whole with videos missing from it.
 */
async function deleteAged(nowMs: number): Promise<number> {
  const bySource = new Map<string, { readonly orgId: string; readonly sourceId: string; readonly ids: string[] }>();
  for (const row of await agedVideos(iso(nowMs - DELETE_AFTER_MS))) {
    const key = `${row.org_id}|${row.source_id}`;
    const seen = bySource.get(key) ?? { orgId: row.org_id, sourceId: row.source_id, ids: [] };
    seen.ids.push(row.id);
    bySource.set(key, seen);
  }
  let deleted = 0;
  for (const { orgId, sourceId, ids } of bySource.values()) {
    await startListAgain(orgId, sourceId);
    deleted += await deleteVideos(orgId, ids);
  }
  // asking again normally keeps them from this age: a line here says a channel could not be asked about for four days
  if (bySource.size > 0) console.warn(`[automation] ${deleted} kept videos of ${bySource.size} channels passed ${DELETE_AFTER_MS / DAY_MS} days unread and were deleted; their lists start again`);
  return deleted;
}

/** The videos whose facts were last read before `cutoff`, and those listed before it whose facts were never read. */
async function agedVideos(cutoff: string): Promise<AgedVideo[]> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — what is past its age across every organisation; each row is then deleted within its own
  const read = await admin.from('channel_videos').select('id, org_id, source_id').lt('facts_at', cutoff).limit(AGED_PER_READ);
  // nosemgrep: no-admin-client-query-without-org-filter — what is past its age across every organisation; each row is then deleted within its own
  const neverRead = await admin.from('channel_videos').select('id, org_id, source_id').is('facts_at', null).lt('created_at', cutoff).limit(AGED_PER_READ);
  for (const { error } of [read, neverRead]) if (error) logFailure('the videos past their age could not be read', error);
  return [...((read.data ?? []) as AgedVideo[]), ...((neverRead.data ?? []) as AgedVideo[])];
}

async function startListAgain(orgId: string, sourceId: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('source_channels').update({ first_page_at: null, next_page_token: null, list_complete: false }).eq('org_id', orgId).eq('id', sourceId);
  if (error) logFailure(`the list of source ${sourceId} could not be told to start again`, error);
}

// ── runs and drafts ─────────────────────────────────────────────────────────

type OldRun = RunAsAsked & Pick<WorkflowRunRow, 'org_id'>;

/** The runs past their age that still keep what YouTube said of their video, forgotten; how many. */
async function forgetOldRuns(nowMs: number): Promise<number> {
  const byOrg = new Map<string, Map<string, OldRun>>();
  for (const run of await runsToldBefore(iso(nowMs - DELETE_AFTER_MS))) {
    byOrg.set(run.org_id, (byOrg.get(run.org_id) ?? new Map<string, OldRun>()).set(run.id, run));
  }
  let forgotten = 0;
  for (const [orgId, runs] of byOrg) {
    const all = [...runs.values()];
    for (let from = 0; from < all.length; from += RUNS_PER_FORGET) forgotten += await forgetRunFacts(orgId, all.slice(from, from + RUNS_PER_FORGET));
  }
  return forgotten;
}

/** The runs started before `cutoff` that keep a title, and those that keep an owner record; one may be both. */
async function runsToldBefore(cutoff: string): Promise<OldRun[]> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — what is past its age across every organisation; each run is then written within its own
  const titled = await admin.from('workflow_runs').select('id, org_id, request').lt('started_at', cutoff).not('request->>title', 'is', null).limit(RUNS_PER_FORGET);
  // nosemgrep: no-admin-client-query-without-org-filter — what is past its age across every organisation; each run is then written within its own
  const owned = await admin.from('workflow_runs').select('id, org_id, request').lt('started_at', cutoff).not('request->>owner', 'is', null).limit(RUNS_PER_FORGET);
  for (const { error } of [titled, owned]) if (error) logFailure('the runs past their age could not be read', error);
  return [...((titled.data ?? []) as OldRun[]), ...((owned.data ?? []) as OldRun[])];
}

/** The drafts that waited past their age in our plain words, set aside; how many. */
async function setOldDraftsAside(nowMs: number): Promise<number> {
  const old = await plainDraftsBefore(iso(nowMs - DELETE_AFTER_MS), DRAFTS_PER_MINUTE);
  if (isFailure(old)) return 0;
  const settled = await inLanes(old, LANE_WIDTH, (draft) => settleDraft(draft.orgId, draft.id, 'discarded', iso(nowMs)));
  const aside = old.filter((_, index) => settled[index] === true);
  for (const orgId of new Set(aside.map((draft) => draft.orgId))) await publishLive(orgId, 'runs');
  return aside.length;
}
