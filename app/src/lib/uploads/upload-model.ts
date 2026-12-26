import type { UploadStop, WayAnswer } from './source-upload';

/**
 * ── What this tab is sending, or sent (ADR-173) ──────────────────────────────
 *
 * One entry per run, kept by the provider above the pages (`upload-provider.tsx`), so an upload is told by every page
 * and survives the window it began in. The files and the controllers stay out of it: they are not state to draw.
 * Pure.
 */

export type UploadState = 'sending' | 'stopped' | 'done';

export type Upload = {
  readonly runId: string;
  readonly name: string;
  readonly sizeBytes: number;
  readonly received: number;
  readonly state: UploadState;
  readonly stop: UploadStop | null;
};

export type UploadEvent =
  | { readonly type: 'started'; readonly runId: string; readonly name: string; readonly sizeBytes: number }
  | { readonly type: 'progress'; readonly runId: string; readonly received: number }
  /** `stop` is null when the whole file is in */
  | { readonly type: 'ended'; readonly runId: string; readonly stop: UploadStop | null }
  | { readonly type: 'dismissed'; readonly runId: string };

/** What came of an upload: in whole, or stopped for a reason. */
function ended(upload: Upload, stop: UploadStop | null): Upload {
  return stop === null ? { ...upload, state: 'done', stop, received: upload.sizeBytes } : { ...upload, state: 'stopped', stop };
}

export function uploadsReducer(uploads: readonly Upload[], event: UploadEvent): readonly Upload[] {
  switch (event.type) {
    case 'started': {
      const { runId, name, sizeBytes } = event;
      const before = uploads.find((upload) => upload.runId === runId);
      // the same file going on keeps what came in until the run says how much it holds
      const received = before && before.name === name && before.sizeBytes === sizeBytes ? before.received : 0;
      return [...uploads.filter((upload) => upload.runId !== runId), { runId, name, sizeBytes, received, state: 'sending', stop: null }];
    }
    case 'progress':
      return uploads.map((upload) => (upload.runId === event.runId && upload.state === 'sending' ? { ...upload, received: event.received } : upload));
    case 'ended':
      return uploads.map((upload) => (upload.runId === event.runId && upload.state === 'sending' ? ended(upload, event.stop) : upload));
    case 'dismissed':
      return uploads.filter((upload) => upload.runId !== event.runId);
  }
}

/** Whether a file this tab was handed is not whole at the server: the tab alone holds it, so a fresh page asks for it again. */
export const holdsUnsent = (uploads: readonly Upload[]): boolean => uploads.some((upload) => upload.state !== 'done');

export const isSending = (uploads: readonly Upload[]): boolean => uploads.some((upload) => upload.state === 'sending');

/** How much of the file is in, as a whole percent. */
export function sentShare(upload: Pick<Upload, 'received' | 'sizeBytes'>): number {
  return upload.sizeBytes > 0 ? Math.floor((upload.received / upload.sizeBytes) * 100) : 0;
}

/**
 * What the run's route says about a run that may need its file: a whole file, or a run that takes none any more (409),
 * needs nothing; a file not whole yet is needed; anything else says nothing either way, no answer among it, and a 404,
 * which a connection to set up again and a workflow switched off are answered with too.
 */
export function neededFrom(answer: WayAnswer): 'yes' | 'no' | 'unreachable' {
  if (answer.status === 409) return 'no';
  if (answer.status !== 200 || !answer.received) return 'unreachable';
  if (answer.received.complete === true) return 'no';
  return answer.received.complete === false ? 'yes' : 'unreachable';
}
