import type { BuildState } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';

/**
 * ── Where a long video can come from: built or soon ─────────────────────────
 *
 * The sources the product means to take. A source is `built` when the media
 * service holds the module that fetches it
 * (`addons/media/uwu_media/clips/<module>.py`); `sources.test.ts` holds each
 * entry to that tree. YouTube is the one a run can fetch today, and only
 * through the address bought for the server (ADR-097).
 *
 * A brand keeps its own name in every language; a source that is not a brand
 * is named by a message. Client-safe: no zod, no server import.
 */

export const SOURCE_ORDER = ['youtube', 'upload', 'drive', 'facebook', 'instagram', 'tiktok'] as const;
export type SourceId = (typeof SOURCE_ORDER)[number];

export type SourceEntry = {
  readonly id: SourceId;
  readonly state: BuildState;
  /** the media service's module that fetches it, or will */
  readonly module: string;
  /** the brand, the same in every language; null where the source is not a brand */
  readonly name: string | null;
  /** what it is called where it is not a brand */
  readonly nameKey: MessageKey | null;
};

export const SOURCE_REGISTRY = {
  youtube: { id: 'youtube', state: 'built', module: 'youtube', name: 'YouTube', nameKey: null },
  // the spec's T11: a file sent from the person's computer, and a Drive link
  upload: { id: 'upload', state: 'soon', module: 'upload', name: null, nameKey: 'runsetup.source.upload' },
  drive: { id: 'drive', state: 'soon', module: 'drive', name: 'Google Drive', nameKey: null },
  facebook: { id: 'facebook', state: 'soon', module: 'facebook', name: 'Facebook', nameKey: null },
  instagram: { id: 'instagram', state: 'soon', module: 'instagram', name: 'Instagram', nameKey: null },
  tiktok: { id: 'tiktok', state: 'soon', module: 'tiktok', name: 'TikTok', nameKey: null },
} as const satisfies Record<SourceId, SourceEntry>;

export function sourceState(id: SourceId): BuildState {
  return SOURCE_REGISTRY[id].state;
}

/**
 * How a YouTube run gets its video (ADR-173): its owner's file, through a door (`doors.ts`), on a video YouTube says
 * a connected channel owns; or its link, which the media service refuses for YouTube since YT-1. The conductor reads
 * it: while it is the owner's file, an automatic run stops with its reason, since nobody is there to send one.
 */
export type SourceTakes = 'owner-file' | 'link';
export const YOUTUBE_TAKES: SourceTakes = 'owner-file';
