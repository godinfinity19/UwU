import type { Failure, Found } from '@/lib/action-result';
import { askOverHttp } from '@/lib/net/ask-over-http';

import type { ClipsRunView } from './clips-actions';

/** Where a run is read: its id is one segment of the address, whatever it holds. */
export function runReadAddress(runId: string): string {
  return `/api/clips/${encodeURIComponent(runId)}`;
}

/**
 * One read of a run, from its own route (`app/api/clips/[run]/route.ts`, ADR-169): what its server answered (the
 * run's view, or why it could not say), or a thrown error when no answer came back. The follow counts a throw as a
 * passing failure and reads again (`followClipsRun`).
 */
export function readRunOverHttp(fetcher: typeof fetch, runId: string, signal: AbortSignal): Promise<Found<ClipsRunView> | Failure> {
  return askOverHttp(fetcher, runReadAddress(runId), { signal }, isRunView);
}

/** Whether a value has the shape of a run's view: its status and its lists. */
function isRunView(value: unknown): value is ClipsRunView {
  if (typeof value !== 'object' || value === null) return false;
  const view = value as { status?: unknown; clips?: unknown; dropped?: unknown };
  return typeof view.status === 'string' && Array.isArray(view.clips) && Array.isArray(view.dropped);
}
