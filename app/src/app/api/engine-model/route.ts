import { answerHookAsk, BODY_MAX_BYTES, callerAddress, withinKnocks } from '@/lib/engine-model/gateway';

/**
 * The model's gateway, as an engine's workflow reaches it (ADR-166): one clip's hook a request, multipart, opened
 * only with the pass its run was handed (`lib/engine-model/`). Anyone can knock, so nothing is read before the body
 * has said its length (an engine's HTTP node always does), that length fits any ask, and the caller's address is
 * within its knocks. What was asked is answered in JSON, never cached.
 */

export const dynamic = 'force-dynamic';

/** A length as a request writes it: digits alone, of a size a number holds exactly. */
const LENGTH = /^\d{1,15}$/;

const answer = (body: Readonly<Record<string, unknown>>, status: number): Response =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: Request): Promise<Response> {
  const declared = request.headers.get('content-length');
  if (declared === null || !LENGTH.test(declared)) return answer({ refused: 'length' }, 411);
  if (Number(declared) > BODY_MAX_BYTES) return answer({ refused: 'too-large' }, 413);
  if (!(await withinKnocks(callerAddress(request.headers)))) return answer({ refused: 'knocks' }, 429);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return answer({ refused: 'unreadable' }, 400);
  }
  const answered = await answerHookAsk(form);
  return answer(answered.body, answered.status);
}
