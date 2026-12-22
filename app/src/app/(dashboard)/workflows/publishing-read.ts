import type { Failure, Found } from '@/lib/action-result';
import { askOverHttp } from '@/lib/net/ask-over-http';
import type { AccountFactsById } from '@/lib/publishing/account-facts';
import type { Publication } from '@/lib/publishing/publications';

import { runReadAddress } from './clips-read';
import type { RunPublishing } from './publish-actions';

/**
 * ── What a workflow page asks over HTTP beside its runs (ADR-169) ───────────
 *
 * Each asks the route of the server function it is named for. Any of them may wait on a platform or an engine, and as
 * server actions they waited in one line with the page's writes (`src/test/page-reads.test.ts` keeps them out of it).
 */

/** The run's accounts, publications and drafts (`readPublishing`). */
export function readPublishingOverHttp(fetcher: typeof fetch, runId: string, signal: AbortSignal): Promise<Found<RunPublishing> | Failure> {
  return askOverHttp(fetcher, publishingAddress(runId), { signal }, isRunPublishing);
}

/** Asks the server to move what a platform holds (`advancePublications`): a POST, since it may publish. It takes no signal: it is never cut off. */
export function advanceOverHttp(fetcher: typeof fetch, runId: string): Promise<Found<{ readonly publications: readonly Publication[] }> | Failure> {
  return askOverHttp(fetcher, publishingAddress(runId), { method: 'POST' }, isMoved);
}

/** What a publish window reads of its accounts (`readWindowFacts`). It takes no signal: the server may be keeping a sign-in it has just renewed. */
export function readFactsOverHttp(fetcher: typeof fetch, accountIds: readonly string[]): Promise<Found<AccountFactsById> | Failure> {
  const asked = new URLSearchParams(accountIds.map((id) => ['account', id]));
  return askOverHttp(fetcher, `/api/publishing-accounts/facts?${asked}`, {}, isFactsById);
}

/** Whether clips can be made on a connection (`checkClipsReady`). */
export function askReadyOverHttp(fetcher: typeof fetch, connectionId: string, signal: AbortSignal): Promise<Found<{ readonly ready: boolean }> | Failure> {
  return askOverHttp(fetcher, `/api/engines/${encodeURIComponent(connectionId)}/clips`, { signal }, isReadiness);
}

const publishingAddress = (runId: string): string => `${runReadAddress(runId)}/publishing`;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isMoved = (value: unknown): value is { publications: readonly Publication[] } => isObject(value) && Array.isArray(value.publications);
const isRunPublishing = (value: unknown): value is RunPublishing =>
  isObject(value) && Array.isArray(value.accounts) && Array.isArray(value.publications) && Array.isArray(value.drafts);
const isFactsById = (value: unknown): value is AccountFactsById => isObject(value) && Object.values(value).every((own) => isObject(own) && typeof own.ok === 'boolean');
const isReadiness = (value: unknown): value is { ready: boolean } => isObject(value) && typeof value.ready === 'boolean';
