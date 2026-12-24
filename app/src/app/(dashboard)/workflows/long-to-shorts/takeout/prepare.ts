import type { ActionResult } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { isFromEarlierBuild } from '@/lib/stale-build';
import { entryBytes } from '@/lib/takeout/entry-bytes';
import { matchArchive, type Matched } from '@/lib/takeout/match-archive';
import { readArchives, type ArchiveVideo } from '@/lib/takeout/read-archives';
import type { ChannelVideo, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';
import type { WorkflowRun } from '@/lib/workspace/types';

import { mayNeedFile } from '../../clips-model';
import { readDurationMs } from '../file-length';

/**
 * ── What an archive holds, against the person's channels ─────────────────────
 *
 * Read on their computer, then their channels are walked once and every file is matched there. A video a run waits
 * for is picked up where it was left; one a run was already started for is started again only when the person asks.
 */

export type Group = 'waiting' | 'ready' | 'started' | 'unmatched';

export type Row = {
  readonly key: string;
  readonly name: string;
  readonly group: Group;
  readonly file: ArchiveVideo;
  readonly video: ChannelVideo | null;
  readonly durationMs: number | null;
  /** the run that waits for this file; null for a video of any other group */
  readonly runId: string | null;
};

export type PrepareStep = 'reading' | 'checking' | 'matching';

export type Prepared =
  | { readonly ok: true; readonly rows: readonly Row[] }
  | { readonly ok: false; readonly key: MessageKey; readonly fileName?: string | null; readonly part?: number };

export type PrepareDoors = {
  readonly walk: (cursor: WalkCursor | null) => Promise<ActionResult<WalkAnswer>>;
  /** the run of a video that waits for a file of this very size, or null */
  readonly waitingRun: (video: ChannelVideo, sizeBytes: number) => Promise<string | null>;
  readonly sleep: (ms: number) => Promise<void>;
};

/**
 * Finds the run a video's file is for. The channel's list names only the first run a video ever had, so a later one is
 * looked for among the page's own (`runs`); the list's is taken as well where the page is too young to hold it. The
 * server is asked, which is paced, only where the page's record leaves the question open: not about a run started on a
 * file of another size, which it would refuse, nor about one this tab is `sending` its file to already.
 */
export function waitingRunAmong(
  runs: readonly WorkflowRun[],
  sending: ReadonlySet<string>,
  ask: (runId: string) => Promise<'yes' | 'no' | 'unreachable'>,
): PrepareDoors['waitingRun'] {
  return async ({ videoId, runId }, sizeBytes) => {
    const open = runs.filter(({ request }) => request?.videoId === videoId && (request.file?.sizeBytes ?? sizeBytes) === sizeBytes).filter(mayNeedFile);
    const older = runId !== null && !runs.some((run) => run.id === runId) ? [runId] : [];
    for (const id of [...open.map((run) => run.id), ...older]) if (!sending.has(id) && (await ask(id)) === 'yes') return id;
    return null;
  };
}

/** How long to wait while another request reads a channel's list, and how many times. */
const BUSY_WAIT_MS = 1500;
const BUSY_TRIES = 20;

type Walked = { readonly videos: readonly ChannelVideo[] } | { readonly key: MessageKey };

async function walkAll(doors: PrepareDoors, signal?: AbortSignal): Promise<Walked> {
  const videos: ChannelVideo[] = [];
  let cursor: WalkCursor | null = null;
  let busy = 0;
  do {
    const answer: ActionResult<WalkAnswer> = await doors.walk(cursor);
    signal?.throwIfAborted();
    if (!answer.ok) return { key: answer.key };
    videos.push(...answer.value.videos);
    cursor = answer.value.cursor;
    if (!answer.value.busy) continue;
    busy += 1;
    if (busy > BUSY_TRIES) return { key: 'takeout.err.busy' };
    await doors.sleep(BUSY_WAIT_MS);
  } while (cursor);
  return { videos };
}

async function lengthOf(file: ArchiveVideo, signal?: AbortSignal): Promise<number | null> {
  signal?.throwIfAborted();
  const bytes = entryBytes(file.source, file.entry);
  // a length can lie at the end of gigabytes: nobody waits for it any more, so the unpacking ends too
  signal?.addEventListener('abort', bytes.close, { once: true });
  try {
    return await readDurationMs(bytes);
  } catch {
    // a video that cannot be read here is found by its size alone, or not at all
    return null;
  } finally {
    bytes.close();
  }
}

async function rowOf(matched: Matched, doors: PrepareDoors): Promise<Row> {
  const { file, video, durationMs } = matched;
  const base = { key: file.key, name: file.name, file, video, durationMs, runId: null };
  if (!video) return { ...base, group: 'unmatched' };
  const runId = await doors.waitingRun(video, file.entry.size);
  if (runId !== null) return { ...base, group: 'waiting', runId };
  return { ...base, group: video.runId === null ? 'ready' : 'started' };
}

/** What `files` hold, sorted; once `signal` stops it nobody waits for the answer, and it reads and asks nothing more. */
export async function prepare(files: readonly File[], doors: PrepareDoors, say: (step: PrepareStep) => void, signal?: AbortSignal): Promise<Prepared> {
  say('reading');
  const read = await readArchives(files);
  if (!read.ok) return read;
  try {
    say('checking');
    const walked = await walkAll(doors, signal);
    if ('key' in walked) return { ok: false, key: walked.key };
    say('matching');
    const rows: Row[] = [];
    for (const matched of await matchArchive(read.videos, walked.videos, (file) => lengthOf(file, signal))) {
      signal?.throwIfAborted();
      rows.push(await rowOf(matched, doors));
    }
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, key: isFromEarlierBuild(error) ? 'err.stale.body' : 'takeout.err.unreachable' };
  }
}
