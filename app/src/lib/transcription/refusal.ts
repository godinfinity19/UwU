import 'server-only';

import { z } from 'zod';

import { retryAfterAt } from '@/lib/net/retry-after';

/**
 * ── What Workers AI says when it does not answer ────────────────────────────────────────────────────────────────
 *
 * A refusal keeps its own words, its HTTP status, Cloudflare's code and request id, and the time it may be asked
 * again, so a run that fails for one can be explained afterwards (ISSUES BUG-100: two refusals of one day ended two
 * runs, and neither said which kind it was). The statuses and the codes are the ones of Cloudflare's errors page
 * (developers.cloudflare.com/workers-ai/platform/errors/, read 2026-12-24).
 */

export type Refusal = {
  readonly kind: 'failed';
  /** True when the same ask may be answered later: a full model, a time-out, a fault of theirs or of the way there. */
  readonly passing: boolean;
  /** Cloudflare's words, cut short. */
  readonly detail: string;
  readonly status?: number;
  readonly code?: number;
  readonly request?: string;
  readonly retryAfterMs?: number;
};

const LONGEST_DETAIL = 300;
const REQUEST_TIMEOUT = 408;
const TOO_MANY = 429;
/** The account's daily share of a free plan is spent until midnight UTC: a 429 like a full model's, that no wait here helps. */
const DAILY_SHARE_SPENT = 3036;

/** The two shapes the binding's own source reads a refusal in (workerd, `src/cloudflare/internal/ai-api.ts`). */
const saidShape = z.object({ code: z.number().int(), message: z.string() });
const refusalShape = z.union([
  z.object({ internalCode: z.number().int(), description: z.string() }).transform(({ internalCode, description }) => ({ code: internalCode, words: description })),
  z.object({ errors: z.tuple([saidShape]).rest(z.unknown()) }).transform(({ errors: [first] }) => ({ code: first.code, words: first.message })),
]);

const mayPass = (status: number, code: number | undefined): boolean =>
  code !== DAILY_SHARE_SPENT && (status === REQUEST_TIMEOUT || status === TOO_MANY || status >= 500);

function parsed(body: string): z.infer<typeof refusalShape> | null {
  try {
    return refusalShape.safeParse(JSON.parse(body)).data ?? null;
  } catch {
    return null;
  }
}

/** The refusal an answer that is not `ok` carries. */
export async function refusalOf(answer: Response, now: number = Date.now()): Promise<Refusal> {
  const body = await answer.text().catch(() => '');
  const said = parsed(body);
  const request = answer.headers.get('cf-ai-req-id');
  const comeBackAt = retryAfterAt(answer.headers.get('retry-after') ?? '', now);
  return {
    kind: 'failed',
    passing: mayPass(answer.status, said?.code),
    detail: (said ? `${said.code}: ${said.words}` : body).slice(0, LONGEST_DETAIL),
    status: answer.status,
    ...(said ? { code: said.code } : {}),
    ...(request ? { request } : {}),
    ...(comeBackAt === null ? {} : { retryAfterMs: Math.max(0, comeBackAt - now) }),
  };
}

/** The refusal of a call that threw: it never reached Cloudflare, or the binding threw `<code>: <words>` itself. */
export function refusalThrown(thrown: unknown): Refusal {
  const words = thrown instanceof Error ? thrown.message : String(thrown);
  const code = Number(/^(?:\w+: )?(\d{4}): /.exec(words)?.[1]) || undefined;
  return { kind: 'failed', passing: code !== DAILY_SHARE_SPENT, detail: words.slice(0, LONGEST_DETAIL), ...(code ? { code } : {}) };
}
