import 'server-only';

import { fail, isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { reportServerTrouble } from '@/lib/observability/server';
import { reachAccount } from '@/lib/publishing/accounts';
import { platformErrorKey, platformLogLine, type PlatformError, type PlatformResult } from '@/lib/publishing/platform-error';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { eligibilityOf, readUploadsPage, readUploadsPlaylist, readVideoFacts, UPLOADS_PAGE_SIZE, type Eligibility, type ListedVideo, type VideoFacts, type VideoFile } from '@/lib/youtube/uploads';
import type { ChannelVideoRow, SourceChannelRow } from '@/types/db';

/**
 * ── A source channel's list, kept (ISSUES PRD-31, ADR-139 amendment #3) ──────
 *
 * The channel a customer chose as full automation's source, and its videos, kept in the database so that a refresh
 * asks YouTube nothing: Google counts every request, even one that brings nothing new, so the saving is in not
 * asking. YouTube is asked only for a page never loaded (where reading stopped), and for the first page at most every
 * six hours, with the pages after it down to the first that holds a video already kept (`readNewestPages`: more than a
 * page may have been uploaded since); the watch asks for a video a notification names. Held as rules:
 *   · a video appears once per channel: a unique key, written so a refresh, a double press or two open tabs never
 *     duplicate it, and its facts are asked of YouTube once;
 *   · the order is the publication instant with the video's id breaking a tie (`list_key`), so a cursor is one value
 *     and a video published meanwhile never shifts a page;
 *   · one page is asked for once even when two people scroll at once: a request takes the reading for a short while
 *     with the row's `updated_at` as its version (as `claimCheck` does), and one that loses lists what is kept;
 *   · a page pointer YouTube no longer takes is walked again from the first page, past the pages already kept;
 *   · "already worked on" is this same table: a new video takes the run kept of it before the list existed, and every
 *     start marks it (`markWorked`), so the automation and the page read one truth;
 *   · a search may ask what each newly kept video's file measures: handed back in memory, kept in no row;
 *   · what is kept of a video is asked again or deleted before its thirtieth day (`kept-facts.ts`).
 * No person is required: everything here is scoped by the organisation it is handed, with the service role, so the
 * Worker's minute can use it as a server action does after its own capability check.
 */

/** How long one request holds the right to ask YouTube for a page: longer than two calls, never a minute. */
export const READ_HOLD_MS = 30_000;
/** How often the first page is asked for again when someone opens the list (the watch's fallback look). */
export const FIRST_PAGE_EVERY_MS = 6 * 60 * 60_000;
/** The most pages one request walks: down to what is kept, or to where reading stopped once YouTube takes its pointer no more. */
const WALK_PAGES = 40;
/** The most runs read to mark a page of new videos worked on. */
const RUNS_READ = 200;

const LIST_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\|[A-Za-z0-9_-]{11}$/;

/** A video of the list, as a page shows it. */
export type SourceVideo = {
  readonly id: string;
  readonly videoId: string;
  readonly title: string;
  readonly publishedAt: string;
  readonly seconds: number | null;
  readonly eligibility: Eligibility | null;
  readonly state: ChannelVideoRow['state'];
  readonly runId: string | null;
  readonly workedAt: string | null;
};

/**
 * A page of the list: its videos, newest first, the cursor after the last, and whether there is more to load.
 * `busy`: YouTube was to be asked and another request holds the reading, so what is kept may be behind.
 */
export type SourceList = { readonly videos: readonly SourceVideo[]; readonly cursor: string | null; readonly more: boolean; readonly busy?: true };

/**
 * What a search asks of a list. `files`: where what each newly kept video's file measures is put; no row keeps it.
 * `firstPageEveryMs`: how old the first page may be, in place of the six hours that do for someone who opens the list.
 */
export type ListOptions = { readonly files?: Map<string, VideoFile>; readonly firstPageEveryMs?: number };

const listKeyOf = (video: Pick<ListedVideo, 'videoId' | 'publishedAt'>): string => `${video.publishedAt}|${video.videoId}`;

/**
 * Choose a YouTube account as a source: its uploads list is read with its own sign-in, and kept once per account.
 * The sign-in must still belong to the channel the account was connected with.
 */
export async function chooseSource(orgId: string, accountId: string): Promise<{ readonly sourceId: string } | Failure> {
  const account = await reachAccount(orgId, accountId);
  if (isFailure(account)) return account;
  if (account.platform !== 'youtube') return fail('auto.err.notYouTube');
  const playlist = await readUploadsPlaylist(account.token);
  if (!playlist.ok) return youtubeFailure('choosing a source', playlist.error);
  if (!playlist.value) return fail('auto.err.noChannel');
  if (playlist.value.channelId !== account.externalId) return fail('auto.err.otherChannel');

  const facts = { channel_id: playlist.value.channelId, uploads_playlist: playlist.value.uploads };
  const existing = await sourceOfAccount(orgId, accountId);
  if (existing !== null) return existing;
  const admin = createSupabaseAdminClient();
  const id = crypto.randomUUID();
  const { error } = await admin.from('source_channels').insert({ id, org_id: orgId, account_id: accountId, ...facts });
  // two choices at once: the other one kept it, and it is the same source
  if (error?.code === '23505') return (await sourceOfAccount(orgId, accountId)) ?? fail('err.notFound');
  return error ? saveFailed(error) : { sourceId: id };
}

/** The source an account is, chosen now when it is not one yet: once chosen, opening it asks YouTube nothing. */
export async function openSource(orgId: string, accountId: string): Promise<{ readonly sourceId: string } | Failure> {
  const existing = await sourceOfAccount(orgId, accountId);
  return existing ?? chooseSource(orgId, accountId);
}

/** The source an account already is, or null. */
async function sourceOfAccount(orgId: string, accountId: string): Promise<{ readonly sourceId: string } | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('source_channels').select('id').eq('org_id', orgId).eq('account_id', accountId).maybeSingle();
  if (error) return readFailed('choosing a source', 'source_channels', error);
  return data ? { sourceId: data.id as string } : null;
}

/**
 * A page of a source's list after `after` (null for the top). What is kept answers first; YouTube is asked only when
 * the top is opened and its last look is older than six hours, or than what `options` says (or there was none), or,
 * while the list is not read to its end, for the next page: when the person has reached the end of what is kept (a
 * cursor past which fewer than a page are kept), or at the top when nothing is kept at all (every upload read so far had
 * no publication time).
 */
export async function listSource(orgId: string, sourceId: string, after: string | null, nowMs: number, options: ListOptions = {}): Promise<SourceList | Failure> {
  if (after !== null && !LIST_KEY.test(after)) return fail('err.invalid');
  const source = await readSource(orgId, sourceId);
  if (isFailure(source)) return source;

  const keptNow = await keptAfter(orgId, sourceId, after);
  if (isFailure(keptNow)) return keptNow;
  const firstPageEveryMs = options.firstPageEveryMs ?? FIRST_PAGE_EVERY_MS;
  const wantsFirst = after === null && (source.first_page_at === null || nowMs - Date.parse(source.first_page_at) >= firstPageEveryMs);
  const wantsNext = (after === null ? keptNow.length === 0 : keptNow.length < UPLOADS_PAGE_SIZE) && !source.list_complete && source.first_page_at !== null;
  if (!wantsFirst && !wantsNext) return pageOf(keptNow, source.list_complete);

  if (!(await takeReading(orgId, source, nowMs))) return { ...pageOf(keptNow, source.list_complete), busy: true };
  // the top is opened with nothing after the cursor only when nothing is kept at all
  const read = wantsFirst ? await readNewestPages(orgId, source, keptNow.length === 0, nowMs, options.files) : await readNextPage(orgId, source, options.files);
  if (isFailure(read)) return read;
  const keptAfterRead = await keptAfter(orgId, sourceId, after);
  if (isFailure(keptAfterRead)) return keptAfterRead;
  return pageOf(keptAfterRead, read.complete);
}

/** Mark this organisation's rows of a video worked on by a run, where no run claimed them yet. */
export async function markWorked(orgId: string, videoId: string, runId: string, atIso: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('channel_videos')
    .update({ run_id: runId, worked_at: atIso })
    .eq('org_id', orgId)
    .eq('video_id', videoId)
    .is('run_id', null);
  // the run is kept either way, and the next list marks the video from the run (`workedBefore`)
  if (error) console.warn(`[automation] a video could not be marked worked on: ${error.code ?? ''} ${error.message}`);
}

/** What a kept video may still grow out of: made public, processed, or a live that ended. */
export const PENDING_ELIGIBILITY = ['not-public', 'not-ready', 'live'] as const satisfies readonly Eligibility[];
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** The most pending rows read to choose the ones due. */
const PENDING_READ = 200;

/**
 * How long a pending video's facts are trusted before YouTube is asked again: a quarter of an hour in its first day
 * (a draft is often made public within hours), an hour in its first week, then twice a day. One call reads fifty, so a
 * channel costs one unit a look whatever it holds.
 */
export function recheckEveryMs(publishedAtMs: number, nowMs: number): number {
  const age = nowMs - publishedAtMs;
  if (age < DAY_MS) return 15 * MINUTE_MS;
  if (age < 7 * DAY_MS) return 60 * MINUTE_MS;
  return 12 * 60 * MINUTE_MS;
}

/** Whether a pending video's facts are due to be asked again. */
export function isRecheckDue(row: Pick<ChannelVideoRow, 'published_at' | 'facts_at'>, nowMs: number): boolean {
  if (row.facts_at === null) return true;
  return nowMs - Date.parse(row.facts_at) >= recheckEveryMs(Date.parse(row.published_at), nowMs);
}

/**
 * Ask YouTube again about the source's kept videos that were not yet to be worked on (private, still processing, or
 * live) and whose facts are due, newest first, fifty at most in one call. A draft made public is then listed like any
 * new video, at the time YouTube says it was made public, so the watch gives it a job. How many became eligible.
 */
export async function recheckPending(orgId: string, sourceId: string, nowMs: number): Promise<number | Failure> {
  const source = await readSource(orgId, sourceId);
  if (isFailure(source)) return source;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('channel_videos')
    .select('*')
    .eq('org_id', orgId)
    .eq('source_id', sourceId)
    .in('eligibility', [...PENDING_ELIGIBILITY])
    .eq('state', 'listed')
    .is('run_id', null)
    .order('list_key', { ascending: false })
    .limit(PENDING_READ);
  if (error) return readFailed('the source list', 'channel_videos', error);
  const due = ((data ?? []) as ChannelVideoRow[]).filter((row) => isRecheckDue(row, nowMs)).slice(0, UPLOADS_PAGE_SIZE);
  if (due.length === 0 || !(await takeReading(orgId, source, nowMs))) return 0;

  const token = await tokenFor(orgId, source);
  if (typeof token !== 'string') return releaseAfter(orgId, source.id, {}, token);
  const described = await readVideoFacts(token, due.map((row) => row.video_id));
  if (!described.ok) return releaseAfter(orgId, source.id, {}, youtubeFailure('asking again about videos not yet public', described.error));
  const factsById = new Map<string, VideoFacts>(described.value.map((facts) => [facts.videoId, facts]));
  const factsAt = new Date(nowMs).toISOString();
  let eligible = 0;
  for (const row of due) {
    const facts = factsById.get(row.video_id) ?? null;
    const moved = factsOf(row.video_id, facts, factsAt);
    const { error: writeError } = await admin.from('channel_videos').update(moved).eq('org_id', orgId).eq('id', row.id);
    if (writeError) console.warn(`[automation] a video's new facts could not be kept: ${writeError.code ?? ''} ${writeError.message}`);
    else if (moved.eligibility === 'eligible') eligible += 1;
  }
  return releaseAfter(orgId, source.id, {}, eligible);
}

/**
 * A kept video's row after YouTube was asked again: what it now is, and when it was published, which YouTube moves to
 * the moment a private video was made public. The list keeps its order by that instant (`list_key`), so a draft made
 * public stands where a video published then would. One YouTube did not return keeps the time of its last read: its
 * title is still that read's, and `kept-facts.ts` counts its thirty days from there.
 */
export function factsOf(videoId: string, facts: VideoFacts | null, factsAt: string) {
  if (facts === null) return { eligibility: 'gone' as Eligibility };
  return {
    title: facts.title,
    published_at: facts.publishedAt,
    list_key: listKeyOf({ videoId, publishedAt: facts.publishedAt }),
    seconds: facts.seconds,
    privacy: facts.privacy,
    upload_status: facts.uploadStatus,
    live: facts.live,
    eligibility: eligibilityOf(facts),
    facts_at: factsAt,
  };
}

async function readSource(orgId: string, sourceId: string): Promise<SourceChannelRow | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('source_channels').select('*').eq('org_id', orgId).eq('id', sourceId).maybeSingle();
  if (error) return readFailed('the source list', 'source_channels', error);
  return (data as SourceChannelRow | null) ?? fail('err.notFound');
}

async function keptAfter(orgId: string, sourceId: string, after: string | null): Promise<ChannelVideoRow[] | Failure> {
  const admin = createSupabaseAdminClient();
  let query = admin.from('channel_videos').select('*').eq('org_id', orgId).eq('source_id', sourceId);
  if (after !== null) query = query.lt('list_key', after);
  const { data, error } = await query.order('list_key', { ascending: false }).limit(UPLOADS_PAGE_SIZE);
  if (error) return readFailed('the source list', 'channel_videos', error);
  return (data ?? []) as ChannelVideoRow[];
}

function pageOf(rows: readonly ChannelVideoRow[], complete: boolean): SourceList {
  const videos = rows.map((row) => ({
    id: row.id,
    videoId: row.video_id,
    title: row.title,
    publishedAt: row.published_at,
    seconds: row.seconds,
    eligibility: (row.eligibility as Eligibility | null) ?? null,
    state: row.state,
    runId: row.run_id,
    workedAt: row.worked_at,
  }));
  const last = rows.at(-1);
  return { videos, cursor: last ? last.list_key : null, more: rows.length === UPLOADS_PAGE_SIZE || !complete };
}

/**
 * Take the right to ask YouTube for a page: no other request holds it, and the row is still the one read (its
 * `updated_at` as its version). False when another request has it.
 */
export async function takeReading(orgId: string, source: Pick<SourceChannelRow, 'id' | 'reading_until' | 'updated_at'>, nowMs: number): Promise<boolean> {
  if (source.reading_until !== null && Date.parse(source.reading_until) > nowMs) return false;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('source_channels')
    .update({ reading_until: new Date(nowMs + READ_HOLD_MS).toISOString() })
    .eq('org_id', orgId)
    .eq('id', source.id)
    .eq('updated_at', source.updated_at)
    .select('id');
  if (error) {
    console.warn(`[automation] the source list's reading could not be taken: ${error.code ?? ''} ${error.message}`);
    return false;
  }
  return (data ?? []).length === 1;
}

/** What a read did to the list: whether it now reaches the list's end. */
type ReadOutcome = { readonly complete: boolean };

/**
 * What was uploaded since the last look, kept from the oldest page up: a look cut short then leaves the newest videos
 * out, which the next look reads again, and never a hole under them, which nothing would. `isEmpty` says no video of
 * the list is kept, so there is none to meet: it starts at its first page, as one never read does.
 */
async function readNewestPages(orgId: string, source: SourceChannelRow, isEmpty: boolean, nowMs: number, files?: Map<string, VideoFile>): Promise<ReadOutcome | Failure> {
  const token = await tokenFor(orgId, source);
  if (typeof token !== 'string') return releaseAfter(orgId, source.id, {}, token);
  const newest = await newestPages(orgId, source, token, source.first_page_at === null || isEmpty ? 1 : WALK_PAGES);
  if (isFailure(newest)) return releaseAfter(orgId, source.id, {}, newest);
  for (const videos of newest.pages.reverse()) {
    const keptPage = await keepVideos(orgId, source.id, token, videos, files);
    if (keptPage !== true) return releaseAfter(orgId, source.id, {}, keptPage);
  }
  const first_page_at = new Date(nowMs).toISOString();
  // where reading stopped deeper in the list is never moved back by a look that met what is kept
  if (newest.isMet) return releaseAfter(orgId, source.id, { first_page_at }, { complete: source.list_complete });
  const complete = newest.next === null;
  return releaseAfter(orgId, source.id, { first_page_at, next_page_token: newest.next, list_complete: complete }, { complete });
}

/** Pages from the top of the list down to the first that holds a video already kept (`isMet`), at most `most` of them. */
type NewestPages = { readonly pages: (readonly ListedVideo[])[]; readonly next: string | null; readonly isMet: boolean };

async function newestPages(orgId: string, source: SourceChannelRow, token: string, most: number): Promise<NewestPages | Failure> {
  const pages: (readonly ListedVideo[])[] = [];
  let next: string | null = null;
  do {
    const page = await readUploadsPage(token, source.uploads_playlist, next);
    if (!page.ok) return youtubeFailure('reading the newest uploads', page.error);
    pages.push(page.value.videos);
    next = page.value.next;
    if (most === 1) break;
    const known = await keptIds(orgId, source.id, page.value.videos.map((video) => video.videoId));
    if (isFailure(known)) return known;
    if (known.size > 0) return { pages, next, isMet: true };
  } while (next !== null && pages.length < most);
  return { pages, next, isMet: false };
}

async function readNextPage(orgId: string, source: SourceChannelRow, files?: Map<string, VideoFile>): Promise<ReadOutcome | Failure> {
  const token = await tokenFor(orgId, source);
  if (typeof token !== 'string') return releaseAfter(orgId, source.id, {}, token);
  const start = source.next_page_token;
  const page = start === null ? null : await readUploadsPage(token, source.uploads_playlist, start);
  // a pointer YouTube no longer takes: the list is walked again from its first page, past what is kept
  const stale = page !== null && !page.ok && page.error.kind === 'rejected' && page.error.status === 400;
  if (page !== null && !page.ok && !stale) return releaseAfter(orgId, source.id, {}, youtubeFailure('reading the next page', page.error));
  const found = page !== null && page.ok ? page.value : await walkToUnkept(orgId, source, token);
  if (isFailure(found)) return releaseAfter(orgId, source.id, {}, found);
  const keptPage = await keepVideos(orgId, source.id, token, found.videos, files);
  if (keptPage !== true) return releaseAfter(orgId, source.id, {}, keptPage);
  const complete = found.next === null;
  return releaseAfter(orgId, source.id, { next_page_token: found.next, list_complete: complete }, { complete });
}

/** The first page, from the top, that holds a video not kept yet, or the last page; at most `WALK_PAGES` pages. */
async function walkToUnkept(orgId: string, source: SourceChannelRow, token: string): Promise<{ videos: readonly ListedVideo[]; next: string | null } | Failure> {
  let pageToken: string | null = null;
  for (let walked = 0; walked < WALK_PAGES; walked += 1) {
    const page = await readUploadsPage(token, source.uploads_playlist, pageToken);
    if (!page.ok) return youtubeFailure('walking the list again', page.error);
    const known = await keptIds(orgId, source.id, page.value.videos.map((video) => video.videoId));
    if (isFailure(known)) return known;
    if (page.value.videos.some((video) => !known.has(video.videoId)) || page.value.next === null) return page.value;
    pageToken = page.value.next;
  }
  console.warn(`[automation] the source list was walked ${WALK_PAGES} pages without finding where reading stopped; the next request walks on`);
  return { videos: [], next: pageToken };
}

async function keptIds(orgId: string, sourceId: string, videoIds: readonly string[]): Promise<Set<string> | Failure> {
  if (videoIds.length === 0) return new Set();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('video_id').eq('org_id', orgId).eq('source_id', sourceId).in('video_id', [...videoIds]);
  if (error) return readFailed('the source list', 'channel_videos', error);
  return new Set((data ?? []).map((row) => row.video_id as string));
}

/**
 * Keep the videos of a page that are not kept yet, each with its facts (asked of YouTube once, in one call) and the
 * run kept of it before, if any. A video YouTube no longer describes is kept as gone, never as one to work on.
 */
async function keepVideos(orgId: string, sourceId: string, token: string, videos: readonly ListedVideo[], files?: Map<string, VideoFile>): Promise<true | Failure> {
  const known = await keptIds(orgId, sourceId, videos.map((video) => video.videoId));
  if (isFailure(known)) return known;
  const fresh = videos.filter((video) => !known.has(video.videoId));
  if (fresh.length === 0) return true;
  const described = await describe(token, fresh.map((video) => video.videoId), files);
  if (!described.ok) return youtubeFailure('reading the facts of new videos', described.error);
  const factsById = new Map<string, VideoFacts>(described.value.map((facts) => [facts.videoId, facts]));
  const runs = await workedBefore(orgId, fresh.map((video) => video.videoId));
  const factsAt = new Date().toISOString();
  const rows = fresh.map((video) => rowOf(orgId, sourceId, video, factsById.get(video.videoId) ?? null, runs.get(video.videoId) ?? null, factsAt));
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; every row carries this org's org_id
  const { error } = await admin.from('channel_videos').upsert(rows, { onConflict: 'source_id,video_id', ignoreDuplicates: true });
  return error ? saveFailed(error) : true;
}

/** The facts of videos, in one call. With `files`, what each one's file measures goes into that map, never into a row. */
async function describe(token: string, videoIds: readonly string[], files?: Map<string, VideoFile>): Promise<PlatformResult<VideoFacts[]>> {
  if (!files) return readVideoFacts(token, videoIds);
  const described = await readVideoFacts(token, videoIds, { files: true });
  if (described.ok) for (const video of described.value) files.set(video.videoId, video.file);
  return described;
}

function rowOf(orgId: string, sourceId: string, video: ListedVideo, facts: VideoFacts | null, run: { id: string; at: string } | null, factsAt: string) {
  return {
    org_id: orgId,
    source_id: sourceId,
    video_id: video.videoId,
    title: facts?.title || video.title,
    published_at: video.publishedAt,
    list_key: listKeyOf(video),
    seconds: facts?.seconds ?? null,
    privacy: facts?.privacy ?? null,
    upload_status: facts?.uploadStatus ?? null,
    live: facts?.live ?? null,
    eligibility: facts ? eligibilityOf(facts) : 'gone',
    facts_at: factsAt,
    run_id: run?.id ?? null,
    worked_at: run?.at ?? null,
  };
}

/** The earliest run kept of each video, in this organisation: the list started after some videos were worked on. */
async function workedBefore(orgId: string, videoIds: readonly string[]): Promise<Map<string, { id: string; at: string }>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('workflow_runs')
    .select('id, started_at, request')
    .eq('org_id', orgId)
    .in('request->>videoId', [...videoIds])
    .order('started_at', { ascending: true })
    .limit(RUNS_READ);
  if (error) {
    // the videos are kept unmarked; a start of one still asks the person first while its run is in the queue (`videoInQueue`)
    console.warn(`[automation] the runs kept before the list could not be read: ${error.code ?? ''} ${error.message}`);
    return new Map();
  }
  const found = new Map<string, { id: string; at: string }>();
  for (const run of data ?? []) {
    const videoId = (run.request as { videoId?: unknown } | null)?.videoId;
    if (typeof videoId === 'string' && !found.has(videoId)) found.set(videoId, { id: run.id as string, at: run.started_at as string });
  }
  return found;
}

/** A token of the source's own channel, or why there is none: its sign-in ended, or now names another channel. */
export async function tokenFor(orgId: string, source: Pick<SourceChannelRow, 'account_id' | 'channel_id'>): Promise<string | Failure> {
  const account = await reachAccount(orgId, source.account_id);
  if (isFailure(account)) return account;
  return account.externalId === source.channel_id ? account.token : fail('auto.err.otherChannel');
}

/** Give the reading back with what moved, and answer `outcome`; a write that fails is logged, never hidden. */
export async function releaseAfter<T>(orgId: string, sourceId: string, moved: Record<string, unknown>, outcome: T): Promise<T> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('source_channels').update({ ...moved, reading_until: null }).eq('org_id', orgId).eq('id', sourceId);
  if (error) console.warn(`[automation] the source list's reading could not be given back: ${error.code ?? ''} ${error.message}`);
  return outcome;
}

function youtubeFailure(step: string, error: PlatformError): Failure {
  reportServerTrouble('automation.source', `[automation] YouTube refused ${step}: ${platformLogLine(error)}`, 'warning', { kind: error.kind });
  return fail(platformErrorKey(error));
}
