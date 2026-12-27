import 'server-only';

import { readCappedBytes } from '@/lib/net/capped-body';
import { isTypeTooLong } from '@/lib/net/content-type';

/**
 * ── The form of an ask, taken apart only when it can be one ─────────────────
 *
 * Anyone can knock, and taking a form apart holds the thread that draws every page on our own server: half a second
 * for 4.5 MiB of empty fields, a tenth for as much in empty parts, a quarter for one part whose head is as long. The
 * pass stands inside the form, so what the form is made of is looked at first, in its bytes as they came. That takes a
 * few milliseconds at the most, and an ask of ours is never near these bounds.
 */

/** The most parts of one ask: a thumbnail's scene has six (`Paint the scene` in `n8n-workflow.json`, as the service sends it). */
const PARTS_MAX = 8;
/** A part's head, which is its name, its file's name and its type. */
const HEAD_MAX_BYTES = 1024;
/** The media service sends a pass and a shape alone, written as an address is (`uwu_media/handover.py`). */
const PLAIN = /^application\/x-www-form-urlencoded\b/i;
const PLAIN_MAX_BYTES = 4 * 1024;

/** What stands between the parts of a multipart form, by its type; null for any other type. */
function delimiterOf(type: string): string | null {
  const [, quoted, bare] = /^multipart\/form-data\s*;.*?\bboundary=(?:"([^"]+)"|([^\s;"]+))/i.exec(type) ?? [];
  const boundary = quoted ?? bare;
  return boundary ? `--${boundary}` : null;
}

/**
 * Whether these bytes are a few parts with short heads, each found by what stands before it. The first stands at the
 * very start: so a type that a stricter reader takes for another delimiter's has no other parts to show it.
 */
function isFewParts(body: Uint8Array, delimiter: string): boolean {
  const bytes = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  let at = 0;
  if (!bytes.subarray(0, delimiter.length).equals(Buffer.from(delimiter))) return false;
  for (let parts = 0; at !== -1 && parts <= PARTS_MAX; parts += 1) {
    const headAt = at + delimiter.length;
    const head = bytes.subarray(headAt, headAt + HEAD_MAX_BYTES);
    if (head.subarray(0, 2).equals(Buffer.from('--'))) return true;
    if (!head.includes('\r\n\r\n')) return false;
    at = bytes.indexOf(delimiter, headAt);
  }
  return false;
}

/** The form a request carries, or null for a body that is none, or more than any ask is made of. */
export async function readForm(request: Request, maxBytes: number): Promise<FormData | null> {
  const type = request.headers.get('content-type') ?? '';
  if (isTypeTooLong(type)) return null;
  const delimiter = delimiterOf(type);
  if (!delimiter && !PLAIN.test(type)) return null;
  const body = await readCappedBytes(request, delimiter ? maxBytes : PLAIN_MAX_BYTES);
  if (!body || (delimiter && !isFewParts(body, delimiter))) return null;
  return new Response(body, { headers: { 'content-type': type } }).formData().catch(() => null);
}
