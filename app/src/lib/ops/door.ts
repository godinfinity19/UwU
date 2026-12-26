import 'server-only';

import { sharedLimiter, type SharedLimiterName } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { callerAddress } from '@/lib/net/caller-address';
import { readCappedBytes } from '@/lib/net/capped-body';

/**
 * ── What our programs' doors share (ADR-190, ADR-206) ───────────────────────
 *
 * A door for one of our own programs reads a body only once it has said a length its largest request fits in and the
 * caller's address is within its knocks; what the body says, and whose it is, are the door's to judge. No answer is kept.
 */

/** A length as a request writes it: digits alone, of a size a number holds exactly. */
const LENGTH = /^\d{1,15}$/;
const NOT_KEPT = { 'cache-control': 'no-store' } as const;

/** The bounds of a door: its largest body, and how often one address may knock, in this isolate and in the shared counter behind it. */
export type DoorBounds = {
  /** what its knocks are counted under, apart from every other door's */
  readonly name: string;
  readonly maxBytes: number;
  readonly perAddress: RateLimitPolicy;
  /** the rate-limit binding that counts them across isolates (`guardrails/edge-limiter.ts`) */
  readonly limiter: SharedLimiterName;
};
export type Knock = { readonly ok: true; readonly body: Uint8Array } | { readonly ok: false; readonly answer: Response };

/** A door that is shut: it says nothing, not even that it is one. */
export const shut = (): Response => new Response(null, { status: 404, headers: NOT_KEPT });
export const answered = (body: object): Response => Response.json(body, { headers: NOT_KEPT });
export const failed = (status: number, error: string): Response => Response.json({ v: 1, error }, { status, headers: NOT_KEPT });
/** A line for the log at its ordinary level: what went through is written down too. */
// eslint-disable-next-line no-console -- reason: a request that went through is written down too, at info, not as a warning
export const note = (line: string): void => console.info(line);

/** A request's body within its door's bounds, or the answer that turns it away unread. */
export async function readKnock(request: Request, { name, maxBytes, perAddress, limiter }: DoorBounds): Promise<Knock> {
  const away = (status: number, error: string): Knock => ({ ok: false, answer: failed(status, error) });
  const declared = request.headers.get('content-length');
  if (declared === null || !LENGTH.test(declared)) return away(411, 'length');
  if (Number(declared) > maxBytes) return away(413, 'too-large');
  if (!(await withinLimits(`${name}:address:${callerAddress(request.headers)}`, perAddress, sharedLimiter(limiter)))) return away(429, 'knocks');
  const body = await readCappedBytes(request, maxBytes);
  return body ? { ok: true, body } : away(400, 'body');
}
