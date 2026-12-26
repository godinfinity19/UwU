import { useEffect, useRef, useState } from 'react';

import { reportTrouble } from '@/lib/observability/client';
import { entryBytes } from '@/lib/takeout/entry-bytes';
import type { VideoChoices, WalkCursor } from '@/lib/templates/content-repost/find';
import { useWorkspace } from '@/lib/workspace/provider';

import { useClipsSource } from '../../clips-source';
import { useUploads } from '@/components/uploads/upload-provider';
import { prepare, type Prepared, waitingRunAmong, type PrepareStep, type Row } from './prepare';
import { alone, insisted, pull, type Pause, type PullStep, type PullVideo } from './pull';

/**
 * ── One archive, from its files to their runs ───────────────────────────────
 *
 * What the window knows: what the archive holds, which videos are picked, and how far sending them has got. Closing
 * the window stops after the video being sent, which the dashboard goes on sending by itself; the same archive chosen
 * again goes on with what is left.
 */

export type Sending = {
  /** every video the person pressed for, in order */
  readonly queue: readonly PullVideo[];
  readonly steps: Readonly<Record<string, PullStep | 'skipped'>>;
  readonly runIds: Readonly<Record<string, string>>;
  readonly running: boolean;
  readonly pause: Pause | null;
  /** another tab is sending an archive */
  readonly elsewhere: boolean;
};

/** What a video is after a step that ends it: nothing is sent for it again. */
const OVER: ReadonlySet<PullStep | 'skipped'> = new Set(['sent', 'damaged', 'other-file', 'already', 'skipped']);

/** An ask of the server that got no answer is worded where it was asked, and told to the error tracker from here. */
async function heard<T>(asked: Promise<T>): Promise<T> {
  try {
    return await asked;
  } catch (error) {
    reportTrouble('source.takeout', error, { online: navigator.onLine });
    throw error;
  }
}

const PICKED_AT_FIRST: ReadonlySet<Row['group']> = new Set(['waiting', 'ready']);

export const isLeft = (sending: Pick<Sending, 'steps'>, key: string): boolean => {
  const step = sending.steps[key];
  return step === undefined || !OVER.has(step);
};

export function useTakeout(files: readonly File[], installId: string | null, choices: VideoChoices) {
  const { takeout } = useClipsSource();
  const uploads = useUploads();
  const { view, retry } = useWorkspace();
  // as the window opened: a later read of the page must not start the reading of the archive again
  const [atOpen] = useState(() => ({
    runs: view.data.runs,
    sending: new Set(uploads.uploads.filter((upload) => upload.state === 'sending').map((upload) => upload.runId)),
  }));
  const [step, setStep] = useState<PrepareStep>('reading');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState<Sending | null>(null);
  const control = useRef<AbortController | null>(null);

  useEffect(() => {
    const stopper = new AbortController();
    const { signal } = stopper;
    const doors = {
      walk: (cursor: WalkCursor | null) => heard(takeout.walk(cursor)),
      waitingRun: waitingRunAmong(atOpen.runs, atOpen.sending, takeout.needs),
      sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
    };
    void prepare(files, doors, (next) => !signal.aborted && setStep(next), signal).then((result) => {
      if (signal.aborted) return;
      setPrepared(result);
      if (result.ok) setPicked(new Set(result.rows.filter((row) => PICKED_AT_FIRST.has(row.group)).map((row) => row.key)));
    });
    return () => stopper.abort();
  }, [files, takeout, atOpen]);

  useEffect(() => () => control.current?.abort(), []);

  const run = async (from: Sending): Promise<void> => {
    if (installId === null) return;
    const stopper = new AbortController();
    control.current?.abort();
    control.current = stopper;
    setSending({ ...from, running: true, pause: null, elsewhere: false });
    const left = from.queue.filter((one) => isLeft(from, one.key)).map((one) => ({ ...one, runId: from.runIds[one.key] ?? one.runId }));
    const doors = {
      start: async (one: PullVideo) => {
        const made = await heard(takeout.start(installId, one.video, choices, one.again));
        // read into the workspace at once, so the run stands under Processing while its file is still going
        if (made.ok) retry();
        return made;
      },
      upload: uploads.start,
    };
    let pause: Pause | null = null;
    const ran = await alone(async () => {
      pause = await pull(
        left,
        doors,
        (key, next, runId) =>
          setSending((was) => was && { ...was, steps: { ...was.steps, [key]: next }, runIds: runId ? { ...was.runIds, [key]: runId } : was.runIds }),
        stopper.signal,
      );
      // and once more at the end: each run now has its file
      retry();
    });
    if (!stopper.signal.aborted) setSending((was) => was && { ...was, running: false, pause, elsewhere: !ran });
  };

  const send = (): Promise<void> => {
    if (!prepared?.ok) return Promise.resolve();
    const queue = prepared.rows.filter((row) => picked.has(row.key)).flatMap(queued);
    return run({ queue, steps: {}, runIds: {}, running: false, pause: null, elsewhere: false });
  };

  return {
    step,
    prepared,
    picked,
    toggle: (key: string): void =>
      setPicked((was) => {
        const next = new Set(was);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    sending,
    send,
    goOn: (): void => void (sending && run(sending)),
    anyway: (key: string): void => void (sending && run({ ...sending, queue: insisted(sending.queue, key) })),
    skip: (key: string): void => void (sending && run({ ...sending, steps: { ...sending.steps, [key]: 'skipped' } })),
    uploadOf: uploads.uploadOf,
  };
}

function queued(row: Row): PullVideo[] {
  const { video, file, durationMs } = row;
  if (!video) return [];
  const facts = { name: file.name, sizeBytes: file.entry.size, durationMs };
  return [
    {
      key: row.key,
      again: row.group === 'started',
      runId: row.runId,
      video: { from: 'file', videoId: video.videoId, accountId: video.accountId, file: facts },
      bytes: entryBytes(file.source, file.entry),
    },
  ];
}
