import 'server-only';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { VideoFacts } from '@/lib/youtube/uploads';

import { factsOf, listSource, openSource, type ListOptions } from './sources';

/**
 * ── The row a named video stands in on its channel's list (ADR-253) ─────────
 *
 * Google hands a file over for a listed video, by its row (`lib/google-way/`), and a pasted link names a video by its
 * id. One the list already keeps answers with its row, and YouTube is asked nothing. One it does not keep yet is never
 * written on its own: a row out of its turn would make the next look stop at it, above uploads nothing would then read
 * (`readNewestPages`). The list is read on instead, as scrolling reads it: its newest uploads first, then the pages
 * under what is kept, until the video is there. Each page is kept, so none is asked for twice, whoever asks again.
 */

/**
 * How long one ask may go on reading: a person waits on it, and their page gives the whole answer a minute
 * (`CHANNEL_READ_LIMIT_MS`). What it costs YouTube needs no bound of its own: past the newest page, none is read twice.
 */
export const READING_BUDGET_MS = 20_000;
/** How long another request that is reading the list is waited on before the next look. */
export const BUSY_WAIT_MS = 1000;

type Clock = { readonly now: () => number; readonly wait: (ms: number) => Promise<void> };
const realClock: Clock = { now: Date.now, wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/** A list of this organisation's, and the answer of a read of it that may have failed. */
type List = { readonly orgId: string; readonly sourceId: string };
type Read = { readonly value: string | null } | Failure;

/** Where a look starts: the top, whatever the age of the last one, or past everything kept. */
type Look = { readonly after: string | null; readonly options: ListOptions };
const NEWEST: Look = { after: null, options: { firstPageEveryMs: 0 } };

/**
 * The row of `video`, as YouTube has just described it, on the list of the channel `accountId` signs in to; null when
 * the list has none to give: the video then waits for its file, as one no list can hand over does.
 */
export async function rowOnList(orgId: string, accountId: string, video: VideoFacts, clock: Clock = realClock): Promise<string | null> {
  const source = await openSource(orgId, accountId);
  if (isFailure(source)) return null;
  const list: List = { orgId, sourceId: source.sourceId };
  const kept = await rowIdOf(list, video.videoId);
  if (isFailure(kept)) return null;
  if (kept.value === null) return readDownTo(list, video.videoId, clock);
  return (await tellRow(orgId, kept.value, video, clock.now())) ? kept.value : null;
}

/**
 * A row kept before says what YouTube said then. When the video was made public decides which export may hold it, so
 * the row is told what YouTube says now before anything goes by it.
 */
async function tellRow(orgId: string, rowId: string, video: VideoFacts, nowMs: number): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const told = factsOf(video.videoId, video, new Date(nowMs).toISOString());
  const { error } = await admin.from('channel_videos').update(told).eq('org_id', orgId).eq('id', rowId);
  if (error) console.warn(`[link] a listed video's new facts could not be kept: ${error.code ?? ''} ${error.message}`);
  return !error;
}

/** Read the list on, a look at a time, until it holds the video; null at its end, at a failure, and when the time is up. */
async function readDownTo(list: List, videoId: string, clock: Clock): Promise<string | null> {
  const until = clock.now() + READING_BUDGET_MS;
  let look = NEWEST;
  while (clock.now() < until) {
    const page = await listSource(list.orgId, list.sourceId, look.after, clock.now(), look.options);
    if (isFailure(page)) return null;
    const row = await rowIdOf(list, videoId);
    if (isFailure(row)) return null;
    if (row.value !== null) return row.value;
    if (page.busy) {
      await clock.wait(BUSY_WAIT_MS);
      continue;
    }
    if (!page.more) return null;
    const oldest = await oldestKeyOf(list);
    if (isFailure(oldest)) return null;
    look = { after: oldest.value, options: {} };
  }
  console.warn(`[link] the list of source ${list.sourceId} was read for ${READING_BUDGET_MS / 1000} seconds without reaching the video a link names; the next ask reads on`);
  return null;
}

async function rowIdOf({ orgId, sourceId }: List, videoId: string): Promise<Read> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('id').eq('org_id', orgId).eq('source_id', sourceId).eq('video_id', videoId).maybeSingle();
  return error ? readFailed('a linked video', 'channel_videos', error) : { value: (data?.id as string | undefined) ?? null };
}

/** The key of the last video kept, past which a look reads on; null when none is kept. */
async function oldestKeyOf({ orgId, sourceId }: List): Promise<Read> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('list_key').eq('org_id', orgId).eq('source_id', sourceId).order('list_key', { ascending: true }).limit(1).maybeSingle();
  return error ? readFailed('a linked video', 'channel_videos', error) : { value: (data?.list_key as string | undefined) ?? null };
}
