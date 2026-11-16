import type { TemplateId } from './catalog';

/**
 * ── Where a workflow's own page lives (ADR-114) ─────────────────────────────
 *
 * A workflow gets a page made for it once that page is built: Long to Shorts is
 * the first. The Workflows list, a run's link on Processing and the redirect
 * from the page's old address all read the address here, so one that moves
 * moves everywhere. `pages.test.ts` holds each address to a page in the tree.
 *
 * Client-safe: no zod, no server import.
 */

/** "Long to Shorts": the `content-repost` template's page. */
export const LONG_TO_SHORTS_PATH = '/workflows/long-to-shorts';

export const WORKFLOW_PAGES: Readonly<Partial<Record<TemplateId, string>>> = { 'content-repost': LONG_TO_SHORTS_PATH };

/** The page of a catalogue workflow, or null while it has none. */
export function workflowPageOf(id: TemplateId): string | null {
  return WORKFLOW_PAGES[id] ?? null;
}
