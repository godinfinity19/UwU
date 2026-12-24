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
};

export type PrepareStep = 'reading' | 'checking' | 'matching';

export type Prepared =
  | { readonly ok: true; readonly rows: readonly Row[] }
  | { readonly ok: false; readonly key: MessageKey; readonly fileName?: string | null; readonly part?: number };

export type PrepareDoors = {
  readonly walk: (cursor: WalkCursor | null) => Promise<ActionResult<WalkAnswer>>;
  /** whether a run still waits for its file */
  readonly needs: (runId: string) => Promise<'yes' | 'no' | 'unreachable'>;
  readonly sleep: (ms: number) => Promise<void>;
};

/** Ask the server about a run only where the page's own record of it leaves the question open: the ask is paced. */
export function askWhereOpen(runs: readonly WorkflowRun[], ask: PrepareDoors['needs']): PrepareDoors['needs'] {
  return async (runId) => {
    const run = runs.find((one) => one.id === runId);
    return run && !mayNeedFile(run) ? 'no' : ask(runId);
  };
}

/** How long to wait while another request reads a channel's list, and how many times. */
const BUSY_WAIT_MS = 1500;
const BUSY_TRIES = 20;

type Walked = { readonly videos: readonly ChannelVideo[] } | { readonly key: MessageKey };

async function walkAll(doors: PrepareDoors): Promise<Walked> {
  const videos: ChannelVideo[] = [];
  let cursor: WalkCursor | null = null;
  let busy = 0;
  do {
    const answer: ActionResult<WalkAnswer> = await doors.walk(cursor);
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

async function lengthOf(file: ArchiveVideo): Promise<number | null> {
  const bytes = entryBytes(file.source, file.entry);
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
  const base = { key: file.key, name: file.name, file, video, durationMs };
  if (!video) return { ...base, group: 'unmatched' };
  if (!video.runId) return { ...base, group: 'ready' };
  const needs = await doors.needs(video.runId);
  return { ...base, group: needs === 'yes' ? 'waiting' : 'started' };
}

export async function prepare(files: readonly File[], doors: PrepareDoors, say: (step: PrepareStep) => void): Promise<Prepared> {
  say('reading');
  const read = await readArchives(files);
  if (!read.ok) return read;
  try {
    say('checking');
    const walked = await walkAll(doors);
    if ('key' in walked) return { ok: false, key: walked.key };
    say('matching');
    const rows: Row[] = [];
    for (const matched of await matchArchive(read.videos, walked.videos, lengthOf)) rows.push(await rowOf(matched, doors));
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, key: isFromEarlierBuild(error) ? 'err.stale.body' : 'takeout.err.unreachable' };
  }
}
