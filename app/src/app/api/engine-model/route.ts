import { readForm } from '@/lib/engine-model/form';
import { answerModelAsk, BODY_MAX_BYTES, withinKnocks } from '@/lib/engine-model/gateway';
import { callerAddress } from '@/lib/net/caller-address';

/**
 * The model's gateway, as an engine's workflow reaches it (ADR-166, ADR-167): one clip's hook, thumbnail idea or
 * thumbnail scene a request, multipart, opened only with the pass its run was handed (`lib/engine-model/`). Anyone
 * can knock, so nothing is read before the body has said its length (an engine's HTTP node always does), that length
 * fits any ask, and the caller's address is within its knocks; and no form is taken apart that is more than an ask is
 * made of (`form.ts`). What was asked is answered in JSON, or a painted scene as the picture itself, and never cached.
 */

export const dynamic = 'force-dynamic';

/** A length as a request writes it: digits alone, of a size a number holds exactly. */
const LENGTH = /^\d{1,15}$/;
const NOT_KEPT = { 'cache-control': 'no-store' } as const;

const answer = (body: Readonly<Record<string, unknown>>, status: number): Response => Response.json(body, { status, headers: NOT_KEPT });

export async function POST(request: Request): Promise<Response> {
  const declared = request.headers.get('content-length');
  if (declared === null || !LENGTH.test(declared)) return answer({ refused: 'length' }, 411);
  if (Number(declared) > BODY_MAX_BYTES) return answer({ refused: 'too-large' }, 413);
  if (!(await withinKnocks(callerAddress(request.headers)))) return answer({ refused: 'knocks' }, 429);
  const form = await readForm(request, BODY_MAX_BYTES);
  if (!form) return answer({ refused: 'unreadable' }, 400);
  const answered = await answerModelAsk(form);
  if ('picture' in answered) {
    const { bytes, type } = answered.picture;
    return new Response(bytes, {
      status: answered.status,
      headers: { ...NOT_KEPT, 'content-type': type, 'content-length': String(bytes.byteLength), 'x-content-type-options': 'nosniff' },
    });
  }
  return answer(answered.body, answered.status);
}
