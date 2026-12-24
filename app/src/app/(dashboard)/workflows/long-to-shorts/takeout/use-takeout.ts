import { useEffect, useRef, useState } from 'react';

import { entryBytes } from '@/lib/takeout/entry-bytes';
import type { VideoChoices } from '@/lib/templates/content-repost/find';
import { useWorkspace } from '@/lib/workspace/provider';

import { useClipsSource } from '../../clips-source';
import { useUploads } from '../../upload/upload-provider';
import { prepare, type Prepared, type PrepareStep, type Row } from './prepare';
import { alone, pull, type Pause, type PullStep, type PullVideo } from './pull';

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
const OVER: ReadonlySet<PullStep | 'skipped'> = new Set(['sent', 'damaged', 'other-file', 'skipped']);

const PICKED_AT_FIRST: ReadonlySet<Row['group']> = new Set(['waiting', 'ready']);

export const isLeft = (sending: Pick<Sending, 'steps'>, key: string): boolean => {
  const step = sending.steps[key];
  return step === undefined || !OVER.has(step);
};

export function useTakeout(files: readonly File[], installId: string | null, choices: VideoChoices) {
  const { takeout } = useClipsSource();
  const uploads = useUploads();
  const { retry } = useWorkspace();
  const [step, setStep] = useState<PrepareStep>('reading');
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState<Sending | null>(null);
  const control = useRef<AbortController | null>(null);

  useEffect(() => {
    let wanted = true;
    const doors = { walk: takeout.walk, needs: takeout.needs, sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) };
    void prepare(files, doors, (next) => wanted && setStep(next)).then((result) => {
      if (!wanted) return;
      setPrepared(result);
      if (result.ok) setPicked(new Set(result.rows.filter((row) => PICKED_AT_FIRST.has(row.group)).map((row) => row.key)));
    });
    return () => {
      wanted = false;
    };
  }, [files, takeout]);

  useEffect(() => () => control.current?.abort(), []);

  const run = async (from: Sending): Promise<void> => {
    if (installId === null) return;
    const stopper = new AbortController();
    control.current?.abort();
    control.current = stopper;
    setSending({ ...from, running: true, pause: null, elsewhere: false });
    const left = from.queue.filter((one) => isLeft(from, one.key)).map((one) => ({ ...one, runId: from.runIds[one.key] ?? one.runId }));
    const doors = {
      start: (one: PullVideo) => takeout.start(installId, one.video, choices, one.again),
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
      // the runs made are read into the workspace, so they stand under Processing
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
      runId: row.group === 'waiting' ? video.runId : null,
      video: { from: 'file', videoId: video.videoId, accountId: video.accountId, file: facts },
      bytes: entryBytes(file.source, file.entry),
    },
  ];
}
