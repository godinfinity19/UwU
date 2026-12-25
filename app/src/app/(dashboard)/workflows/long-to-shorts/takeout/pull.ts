import { fail, type ActionResult, type Failure } from '@/lib/action-result';
import { isFromEarlierBuild } from '@/lib/stale-build';
import type { StartVideo } from '@/lib/templates/content-repost/find';
import { isDamage, type EntryBytes } from '@/lib/takeout/entry-bytes';

import type { UploadEnd, UploadStop } from '@/lib/uploads/source-upload';
import type { UploadFile } from '@/components/uploads/upload-provider';

/**
 * ── Sending the videos picked from an archive ────────────────────────────────
 *
 * One after another: a run is started for a video, and its file is sent whole before the next run is made, so the
 * server never holds more than one unfinished upload. What can pass by itself or by the person (no room, no answer,
 * a refusal) pauses the pull with its reason; a video that cannot ever be sent, or that a run was started for
 * meanwhile, is left and said, and the rest go on. Each video is unpacked once and checked before anything of it is
 * sent: a damaged one gets no run, and leaves no part of itself on a server that would add a sound download's end to it.
 */

export type FileVideo = Extract<StartVideo, { from: 'file' }>;

export type PullVideo = {
  readonly key: string;
  readonly video: FileVideo;
  /** the person asked for a video made already, or pressed to start this one anyway */
  readonly again: boolean;
  /** the run that waits for this file, from an earlier pull or an earlier try */
  readonly runId: string | null;
  readonly bytes: EntryBytes;
};

export type PullStep = 'waiting' | 'checking' | 'starting' | 'sending' | 'sent' | 'damaged' | 'other-file' | 'already';

export type Pause = { readonly key: string } & ({ readonly failure: Failure } | { readonly stop: UploadStop });

export type PullDoors = {
  readonly start: (video: PullVideo) => Promise<ActionResult<{ runId: string }>>;
  readonly upload: (runId: string, file: UploadFile) => Promise<UploadEnd>;
};

type Said = (key: string, step: PullStep, runId: string | null) => void;

/** The videos with the person's word, given at a pause, that the one of `key` is to be made anyway. */
export const insisted = (videos: readonly PullVideo[], key: string): PullVideo[] => videos.map((one) => (one.key === key ? { ...one, again: true } : one));

/** A video that got no run: left and said where it never can or need not be, and a pause for anything else. */
function noRun(one: PullVideo, why: 'damaged' | Failure, said: Said): Pause | null {
  one.bytes.close();
  if (why === 'damaged' || HAS_A_RUN.has(why.key)) {
    said(one.key, why === 'damaged' ? 'damaged' : 'already', null);
    return null;
  }
  said(one.key, 'waiting', null);
  return { key: one.key, failure: why };
}

/** The two answers that say this video has its run: from the Takeout start, and from the start every way shares. */
const HAS_A_RUN: ReadonlySet<string> = new Set(['takeout.err.already', 'clips.err.alreadyRunning']);

/** Why this video cannot be sent, or null: asked before a run is made, so none is made for nothing. */
async function unfit(bytes: EntryBytes, signal?: AbortSignal): Promise<'damaged' | Failure | null> {
  try {
    await bytes.check(signal);
    return null;
  } catch (error) {
    return isDamage(error) ? 'damaged' : fail('takeout.bad.unreadable');
  }
}

async function runOf(one: PullVideo, doors: PullDoors, said: Said): Promise<string | Failure> {
  if (one.runId) return one.runId;
  said(one.key, 'starting', null);
  try {
    const started = await doors.start(one);
    return started.ok ? started.value.runId : started;
  } catch (error) {
    return fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'clips.err.engine');
  }
}

async function sendOne(one: PullVideo, doors: PullDoors, said: Said, signal?: AbortSignal): Promise<Pause | null> {
  said(one.key, 'checking', one.runId);
  const bad = await unfit(one.bytes, signal);
  if (signal?.aborted) return null;
  if (bad) return noRun(one, bad, said);
  const runId = await runOf(one, doors, said);
  if (typeof runId !== 'string') return noRun(one, runId, said);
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
    const pause = await sendOne(one, doors, said, signal);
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
