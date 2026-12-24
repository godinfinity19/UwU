import 'server-only';

import type { ArchiveSource } from '@/lib/archive';
import { readCappedBytes } from '@/lib/net/capped-body';
import { resilientFetch } from '@/lib/net/resilient-fetch';

/**
 * ── An archive of an export, read where Google keeps it ──────────────────────
 *
 * A signed address read by byte range, as the media service reads it (`uwu_media/far_archive.py`): Google's storage
 * alone, over https, no redirect followed, and nothing taken but the range asked for. The address is as good as the
 * person's videos, so no error here holds it, nor what `fetch` said, which may.
 */

const HOST = /^(?:[a-z0-9-]+\.)*storage\.googleapis\.com$/;
const CONTENT_RANGE = /^bytes (\d{1,15}-\d{1,15})\/(\d{1,15})$/;
const READ_TIMEOUT_MS = 30_000;

/** Whether an address may be asked at all. */
export function isGoogleStorage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return protocol === 'https:' && port === '' && username === '' && password === '' && HOST.test(hostname);
}

type Range = { readonly bytes: Uint8Array; readonly total: number };

async function readRange(address: string, first: number, length: number): Promise<Range> {
  const range = `${first}-${first + length - 1}`;
  let res: Response;
  try {
    res = await resilientFetch(address, { headers: { range: `bytes=${range}` }, redirect: 'manual', signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  } catch {
    throw new Error('The storage did not answer.');
  }
  const told = CONTENT_RANGE.exec(res.headers.get('content-range') ?? '');
  // only an answer that carries the very range is one, whatever its status says
  if (told?.[1] !== range) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`The storage answered HTTP ${res.status} for a range.`);
  }
  const bytes = await readCappedBytes(res, length);
  if (!bytes) throw new Error('The storage’s answer was cut off or longer than its range.');
  return { bytes, total: Number(told[2]) };
}

/** The archive at an address, its length asked for with its first byte: a signed address may be signed for reading alone. */
export async function openFarArchive(address: string): Promise<ArchiveSource> {
  const { total } = await readRange(address, 0, 1);
  return { length: total, read: async (offset, length) => (await readRange(address, offset, length)).bytes };
}
