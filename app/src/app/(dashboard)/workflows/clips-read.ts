import type { ClipsAnswer } from './clips-model';

/**
 * ── A run read over HTTP (ADR-169) ──────────────────────────────────────────
 *
 * A page reads a run it follows from its own route (`app/api/clips/[run]/route.ts`), never through a server action:
 * Next sends a page's server actions one at a time and none can be given up, so one read that hung held every action
 * of the page (ISSUES `BUG-58`). Pure, with the fetch handed in, and client-safe.
 */

/** Where a run is read: its id is one segment of the address, whatever it holds. */
export function runReadAddress(runId: string): string {
  return `/api/clips/${encodeURIComponent(runId)}`;
}

/** A read of a run that brought back no answer: a page that was not one, or a body of another shape. */
export class RunReadError extends Error {
  override name = 'RunReadError';
}

/**
 * One read of a run: what its server answered (the run's view, or why it could not say), or a thrown error when no
 * answer came back (the network, a gateway's page, a read given up through its signal). The follow counts a throw
 * as a passing failure and reads again (`followClipsRun`).
 */
export async function readRunOverHttp(fetcher: typeof fetch, runId: string, signal: AbortSignal): Promise<ClipsAnswer> {
  const response = await fetcher(runReadAddress(runId), { signal, cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok) throw new RunReadError(`The run's read answered HTTP ${response.status}.`);
  const body: unknown = await response.json().catch(() => null);
  if (!isClipsAnswer(body)) throw new RunReadError("The run's read answered something that is not a run's answer.");
  return body;
}

/** Whether a body has the shape of `readClips`'s answer: a view with its status and its lists, or a refusal with its key. */
function isClipsAnswer(body: unknown): body is ClipsAnswer {
  if (typeof body !== 'object' || body === null) return false;
  const answer = body as { ok?: unknown; key?: unknown; value?: unknown };
  if (answer.ok === false) return typeof answer.key === 'string';
  if (answer.ok !== true || typeof answer.value !== 'object' || answer.value === null) return false;
  const view = answer.value as { status?: unknown; clips?: unknown; dropped?: unknown };
  return typeof view.status === 'string' && Array.isArray(view.clips) && Array.isArray(view.dropped);
}
