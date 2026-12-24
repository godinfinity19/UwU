import { fail, type ActionResult, type Failure } from '@/lib/action-result';
import type { StartVideo } from '@/lib/templates/content-repost/find';
import type { EntryBytes } from '@/lib/takeout/entry-bytes';

import type { UploadEnd, UploadStop } from '../../source-upload';
import type { UploadFile } from '../../upload/upload-provider';

/**
 * ── Sending the videos picked from an archive ────────────────────────────────
 *
 * One after another: a run is started for a video, and its file is sent whole before the next run is made, so the
 * server never holds more than one unfinished upload. What can pass by itself or by the person (no room, no answer,
 * a refusal) pauses the pull with its reason; a video that cannot ever be sent is left and said, and the rest go on.
 */

export type FileVideo = Extract<StartVideo, { from: 'file' }>;

export type PullVideo = {
  readonly key: string;
  readonly video: FileVideo;
  /** the person asked for a video made already */
  readonly again: boolean;
  /** the run that waits for this file, from an earlier pull or an earlier try */
  readonly runId: string | null;
  readonly bytes: EntryBytes;
};

export type PullStep = 'waiting' | 'starting' | 'sending' | 'sent' | 'damaged' | 'other-file';

export type Pause = { readonly key: string } & ({ readonly failure: Failure } | { readonly stop: UploadStop });

export type PullDoors = {
  readonly start: (video: PullVideo) => Promise<ActionResult<{ runId: string }>>;
  readonly upload: (runId: string, file: UploadFile) => Promise<UploadEnd>;
};

type Said = (key: string, step: PullStep, runId: string | null) => void;

async function runOf(one: PullVideo, doors: PullDoors, said: Said): Promise<string | Failure> {
  if (one.runId) return one.runId;
  said(one.key, 'starting', null);
  try {
    const started = await doors.start(one);
    return started.ok ? started.value.runId : started;
  } catch {
    return fail('clips.err.engine');
  }
}

async function sendOne(one: PullVideo, doors: PullDoors, said: Said): Promise<Pause | null> {
  const runId = await runOf(one, doors, said);
  if (typeof runId !== 'string') {
    said(one.key, 'waiting', null);
    return { key: one.key, failure: runId };
  }
  said(one.key, 'sending', runId);
  const { bytes, video } = one;
  const end = await doors.upload(runId, { name: video.file.name, size: bytes.size, slice: bytes.slice });
  bytes.close();
  if (end.ok) said(one.key, 'sent', runId);
  else if (end.stop === 'damaged' || end.stop === 'other-file') said(one.key, end.stop, runId);
  else {
    said(one.key, 'waiting', runId);
    return { key: one.key, stop: end.stop };
  }
  return null;
}

/** Send `videos` in order; null once all are dealt with or `signal` stops it, else why it paused and at which. */
export async function pull(videos: readonly PullVideo[], doors: PullDoors, said: Said, signal?: AbortSignal): Promise<Pause | null> {
  for (const one of videos) {
    if (signal?.aborted) return null;
    const pause = await sendOne(one, doors, said);
    if (pause) return pause;
  }
  return null;
}

/** The browser's lock that lets one tab send an archive at a time. */
const LOCK = 'uwu.takeout.pull';

/** Run `work` unless another tab is pulling already; false when one is. A browser with no locks runs it. */
export async function alone(work: () => Promise<void>): Promise<boolean> {
  const locks = globalThis.navigator?.locks;
  if (!locks) {
    await work();
    return true;
  }
  return locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return false;
    await work();
    return true;
  });
}
