import type { ActionResult } from '@/lib/action-result';
import type { GoogleView } from '@/lib/google-way/view';

/**
 * ── What waits for Google, read over HTTP (ADR-169) ─────────────────────────
 *
 * One read of its route (`app/api/google-way/route.ts`): the view, or why it could not be said; a thrown error when no
 * answer came back. Pure, with the fetch handed in, and client-safe.
 */
export async function readGoogleWayOverHttp(fetcher: typeof fetch, signal?: AbortSignal): Promise<ActionResult<GoogleView>> {
  const response = await fetcher('/api/google-way', { signal, cache: 'no-store', headers: { accept: 'application/json' } });
  const body: unknown = response.ok ? await response.json().catch(() => null) : null;
  if (!isAnswer(body)) throw new Error(`The read of what waits for Google brought no answer (HTTP ${response.status}).`);
  return body;
}

/** Whether a body has the shape of `readGoogleWay`'s answer: the two lists, or a refusal with its key. */
function isAnswer(body: unknown): body is ActionResult<GoogleView> {
  if (typeof body !== 'object' || body === null) return false;
  const answer = body as { ok?: unknown; key?: unknown; value?: { grants?: unknown; waits?: unknown } | null };
  if (answer.ok === false) return typeof answer.key === 'string';
  return answer.ok === true && Array.isArray(answer.value?.grants) && Array.isArray(answer.value?.waits);
}
