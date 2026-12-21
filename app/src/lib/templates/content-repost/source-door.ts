import 'server-only';

import { z } from 'zod';

import { requestEngine } from '@/lib/engines/http';
import { engineFail, type EngineResult } from '@/lib/engines/port';

import { bearer, engineUrl, isRunId, NOT_HTTP, type Door } from './engine';
import { FILE_MAX_BYTES, isStretchOf, type SourceReceived } from './source-file';

/**
 * ── The engine's doors for a run's own file (ADR-173, YT-4) ──────────────────
 *
 * Two doors of the run workflow: one takes a stretch of the file, the bytes themselves, and hands it to the media
 * service (`uwu_media/intake.py`); the other says how much of it has come in. Each knocks with a token signed with
 * the run key, as every door of this template does (`engine.ts`). A stretch is idempotent where it lands: the same
 * stretch twice is written once, so a stretch whose answer was lost is sent again.
 */

const SOURCE_PATH = '/webhook/uwu/content-repost/source';
const SOURCE_STATE_PATH = '/webhook/uwu/content-repost/source/state';
const PURPOSE = 'source';
/** A stretch of 8 MiB at 10 Mbit/s takes about 7 s to send; the media service writes it in well under a second. */
const STRETCH_TIMEOUT_MS = 60_000;

const receivedAnswer = z
  .object({
    received: z.number().int().min(0).max(FILE_MAX_BYTES),
    total: z.number().int().min(1).max(FILE_MAX_BYTES),
    complete: z.boolean(),
  })
  .refine((answer) => answer.received <= answer.total && answer.complete === (answer.received === answer.total));

/** Send one stretch of a run's file: `bytes`, to sit at `offset` of a file of `total` bytes. */
export async function sendStretch(door: Door, runId: string, offset: number, total: number, bytes: Uint8Array): Promise<EngineResult<SourceReceived>> {
  if (!isRunId(runId) || !isStretchOf(total, offset, bytes.byteLength)) return engineFail({ kind: 'malformed', detail: 'Not a stretch of a run’s file.' });
  const url = engineUrl(door.baseUrl, `${SOURCE_PATH}?${new URLSearchParams({ runId, offset: String(offset), total: String(total) })}`);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE), bytes, timeoutMs: STRETCH_TIMEOUT_MS, idempotent: true }, receivedAnswer);
}

/** How much of a run's file has come in; a run that has sent none is the engine's 404. */
export async function askAboutSource(door: Door, runId: string): Promise<EngineResult<SourceReceived>> {
  if (!isRunId(runId)) return engineFail({ kind: 'malformed', detail: 'Not a run id the engine gives.' });
  const url = engineUrl(door.baseUrl, SOURCE_STATE_PATH);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE), body: { runId }, idempotent: true }, receivedAnswer);
}
