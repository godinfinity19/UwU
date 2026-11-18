import type { Publication } from '@/lib/publishing/publications';
import type { PublicationStatus, PublishingPlatform } from '@/types/db';

import { isMoving } from '@/app/(dashboard)/workflows/publish/publication-words';

/**
 * ── Publishing, on the Processing page (the owner's word of 2026-11-18, ADR-122) ──
 *
 * A clip sent from its card is seen here too, from the same rows: what is on its way first, then what waits for its
 * time (the soonest first), then what ended in the last day. A clip its platform still holds stays however long
 * that takes. Pure and clock-free: the page passes its instant, so the server's markup and the browser's first paint
 * agree.
 */

/** An account as the list names it. */
export type FeedAccount = { readonly id: string; readonly platform: PublishingPlatform; readonly name: string };

/** What the page is handed: the organisation's accounts by name, and its publications, the most recently touched first. */
export type PublishingFeed = { readonly accounts: readonly FeedAccount[]; readonly publications: readonly Publication[] };

export type FeedRow = { readonly publication: Publication; readonly account: FeedAccount | null };

/** How many rows the list shows. */
export const FEED_LIMIT = 12;
/** How long a publication that ended stays in the list. */
const ENDED_FOR_MS = 24 * 60 * 60 * 1000;

const timeOf = (iso: string | null): number => (iso ? Date.parse(iso) : Number.NaN);

/** The rows the list shows, in its order. A new list: the one given is never reordered. */
export function feedRows(publications: readonly Publication[], accounts: readonly FeedAccount[], nowMs: number, limit: number = FEED_LIMIT): FeedRow[] {
  const newestFirst = (a: Publication, b: Publication): number => timeOf(b.updatedAt) - timeOf(a.updatedAt);
  const moving = publications.filter((publication) => isMoving(publication.status)).sort(newestFirst);
  const waiting = publications
    .filter((publication) => publication.status === 'scheduled')
    .sort((a, b) => (timeOf(a.scheduledFor) || 0) - (timeOf(b.scheduledFor) || 0));
  const ended = publications
    .filter((publication) => !isMoving(publication.status) && publication.status !== 'scheduled' && nowMs - timeOf(publication.updatedAt) <= ENDED_FOR_MS)
    .sort(newestFirst);
  return [...moving, ...waiting, ...ended].slice(0, limit).map((publication) => ({
    publication,
    account: accounts.find((account) => account.id === publication.accountId) ?? null,
  }));
}

/** One of a publication's three steps: sent, with its platform, up. */
export type TrackStep = 'done' | 'going' | 'ahead';

const TRACKS: Readonly<Record<PublicationStatus, readonly [TrackStep, TrackStep, TrackStep] | null>> = {
  scheduled: ['ahead', 'ahead', 'ahead'],
  uploading: ['going', 'ahead', 'ahead'],
  processing: ['done', 'going', 'ahead'],
  testing: ['done', 'going', 'ahead'],
  published: ['done', 'done', 'done'],
  draft: ['done', 'done', 'done'],
  // a row that was refused does not say where it stopped: no step is claimed for it
  failed: null,
  cancelled: ['ahead', 'ahead', 'ahead'],
};

/** How far a publication is, as its three steps; null for one that was refused. */
export function trackOf(status: PublicationStatus): readonly [TrackStep, TrackStep, TrackStep] | null {
  return TRACKS[status];
}

/** Where the list stands on the Processing page: the window that sent a clip links straight to it. */
export const PUBLISHING_ANCHOR = 'publishing';
