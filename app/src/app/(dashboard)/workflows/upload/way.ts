import type { Held, SourceWay, WayAnswer } from '../source-upload';

/**
 * The way from a page to a run's file (`/api/clips/[run]/source`), as `source-upload.ts` takes it: what the route said
 * about how much came in, read only as far as the numbers.
 */

export const retryAfterOf = (res: Response): number | null => {
  const seconds = Number(res.headers.get('retry-after') ?? '');
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
};

/** The run's route, as the upload meets it: what it said, read only as far as the numbers. */
export async function answerOf(res: Response): Promise<WayAnswer> {
  if (res.status !== 200) return { status: res.status, retryAfterSeconds: retryAfterOf(res) };
  const body: unknown = await res.json().catch(() => null);
  const received = typeof body === 'object' && body !== null ? (body as Partial<Held>) : null;
  const isHeld = received && typeof received.received === 'number' && (typeof received.total === 'number' || received.total === null);
  return { status: isHeld ? 200 : 502, received: isHeld ? (received as Held) : null };
}

export function wayTo(runId: string): SourceWay {
  const address = `/api/clips/${encodeURIComponent(runId)}/source`;
  return {
    ask: async () => answerOf(await fetch(address, { cache: 'no-store' })),
    send: async (offset, total, bytes) =>
      answerOf(await fetch(`${address}?${new URLSearchParams({ offset: String(offset), total: String(total) })}`, { method: 'POST', body: bytes })),
  };
}
