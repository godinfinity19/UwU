import 'server-only';

import { isFailure } from '@/lib/action-result';
import { exportAddresses, hasAddresses, readExport } from '@/lib/portability';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';

import { refused, type GatewayAnswer } from './answer';
import type { ModelPass } from './pass';

/**
 * ── Where a run's file lies, the gateway's fifth shape (ADR-215) ─────────────
 *
 * Asked by the media service itself (`uwu_media/handover.py`), never by the workflow: a run whose video Google hands
 * over was started with a pass that seals which export, which of its archives and which bytes. The archive's signed
 * address is as good as the person's videos, so it is opened here, for this answer alone: it is in no start, no saved
 * run and no log line. A workspace the way has been shut for is given nothing, whatever its run was handed.
 */
export async function answerFile(_form: FormData, pass: ModelPass, nowMs: number): Promise<GatewayAnswer> {
  if (!pass.file) return refused(400, 'file');
  if (!isDoorOpenFor(pass.org, 'automatic')) return refused(403, 'door');
  const kept = await readExport(pass.org, pass.file.export);
  // the media service asks again after a 5xx, and takes anything else as final
  if (kept !== null && isFailure(kept)) return refused(503, 'record');
  const address = kept && hasAddresses(kept, nowMs) ? exportAddresses(kept)[pass.file.at] : undefined;
  if (address === undefined) return refused(410, 'ended');
  const { offset, packed, size, method, crc } = pass.file;
  return { status: 200, body: { address, offset, packed, size, method, crc } };
}
