import { PUBLISH_FIELDS } from '@/lib/publishing/options/catalogue';
import { INSTAGRAM, PINTEREST, TIKTOK } from '@/lib/publishing/options/limits';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── One cover for a clip, as far as each platform takes it (the owner's word of 2026-11-18, ADR-122) ──
 *
 * The cover is chosen once, for the clip, and every platform is given as much of it as its API takes: Facebook and
 * Pinterest take a picture (a frame drawn from the clip, or a picture of the person's); Instagram and TikTok take a
 * moment of the clip and draw it themselves, so a picture cannot be handed to them; YouTube's cover is chosen in
 * YouTube for now, and Snapchat's and X's APIs take none. A platform may be given a cover of its own, which wins
 * over the shared one. Pure and client-safe: the window reads what each platform is sent, and says it, from here.
 */

export type CoverPick =
  | { readonly mode: 'auto' }
  | { readonly mode: 'frame'; readonly atMs: number; readonly image: Blob | null }
  | { readonly mode: 'upload'; readonly image: Blob | null };

export const AUTO_COVER: CoverPick = { mode: 'auto' };

/** The platforms whose cover this window chooses. */
export const COVER_PLATFORMS = ['facebook', 'instagram', 'tiktok', 'pinterest'] as const;
export type CoverPlatform = (typeof COVER_PLATFORMS)[number];

/** The clip's shared cover, and the covers given to one platform alone. */
export type Covers = { readonly shared: CoverPick; readonly own: Readonly<Partial<Record<CoverPlatform, CoverPick>>> };

export const NO_COVERS: Covers = { shared: AUTO_COVER, own: {} };

/** What a platform does with a cover: takes a picture, takes a moment of the clip, will take one later, or takes none. */
export type CoverTaking = 'picture' | 'moment' | 'soon' | 'none';

const TAKING: Readonly<Record<CoverPlatform, 'picture' | 'moment'>> = { facebook: 'picture', pinterest: 'picture', instagram: 'moment', tiktok: 'moment' };

/** The latest moment each platform takes as a cover. */
const LATEST_MS: Readonly<Record<CoverPlatform, number>> = {
  facebook: INSTAGRAM.coverAtMsMax,
  instagram: INSTAGRAM.coverAtMsMax,
  tiktok: TIKTOK.coverAtMsMax,
  pinterest: PINTEREST.secondsMax * 1000,
};

export function isCoverPlatform(platform: PublishingPlatform): platform is CoverPlatform {
  return Object.hasOwn(TAKING, platform);
}

export function coverTaking(platform: PublishingPlatform): CoverTaking {
  if (isCoverPlatform(platform)) return TAKING[platform];
  // the catalogue says whether the platform's API takes a cover the product does not send yet (ADR-058)
  return PUBLISH_FIELDS[platform].some((field) => field.id === 'cover' && field.state === 'soon') ? 'soon' : 'none';
}

/** The latest moment a platform takes, in seconds, within the clip's own length. */
export function latestSeconds(platform: CoverPlatform, seconds: number | null): number {
  return Math.max(0, Math.min(seconds ?? 0, LATEST_MS[platform] / 1000));
}

/** The covers a platform may be given as its own: a Pin has no cover of its own, and a moment needs no small copy. */
export function ownModes(platform: CoverPlatform, hasPreview: boolean): readonly CoverPick['mode'][] {
  if (platform === 'pinterest') return hasPreview ? ['frame', 'upload'] : ['upload'];
  if (platform === 'facebook') return hasPreview ? ['auto', 'frame', 'upload'] : ['auto', 'upload'];
  return ['auto', 'frame'];
}

/** What a platform is sent, and where it came from: its own cover, the shared one, or what it falls back to. */
export type Resolved = { readonly pick: CoverPick; readonly from: 'own' | 'shared' | 'fallback' };

export function resolveCover(platform: CoverPlatform, covers: Covers, hasPreview: boolean): Resolved {
  const own = covers.own[platform];
  if (own) return { pick: own, from: 'own' };
  const { shared } = covers;
  if (TAKING[platform] === 'moment') {
    if (shared.mode === 'frame') return { pick: { mode: 'frame', atMs: Math.min(shared.atMs, LATEST_MS[platform]), image: null }, from: 'shared' };
    // a picture cannot be handed to a platform that draws its own from a moment
    return shared.mode === 'upload' ? { pick: AUTO_COVER, from: 'fallback' } : { pick: AUTO_COVER, from: 'shared' };
  }
  if (platform === 'pinterest' && shared.mode === 'auto') {
    // a Pin is refused without a cover: the clip's first frame, or a picture where the clip kept no small copy
    return { pick: hasPreview ? { mode: 'frame', atMs: 0, image: null } : { mode: 'upload', image: null }, from: 'fallback' };
  }
  return { pick: shared, from: 'shared' };
}

/** Whether a cover is a picture ready to be sent: a frame drawn, or a picture picked. */
export const hasPicture = (cover: CoverPick): boolean => cover.mode !== 'auto' && cover.image !== null;

/** Whether a platform's frame still has to be drawn before it can be sent: one it takes as a picture and has none of yet. */
export function needsDrawing(platform: CoverPlatform, pick: CoverPick): boolean {
  return TAKING[platform] === 'picture' && pick.mode === 'frame' && pick.image === null;
}

/** Whether a platform that takes a picture will have one when the clip is sent: one ready, or a frame the window can still draw. */
export function willHavePicture(platform: CoverPlatform, covers: Covers, hasPreview: boolean): boolean {
  const { pick } = resolveCover(platform, covers, hasPreview);
  return hasPicture(pick) || (hasPreview && needsDrawing(platform, pick));
}

/**
 * What the window says of a platform's cover, as one word the page has a sentence for: its own, the shared one, what
 * it falls back to and why, that it is chosen in the platform's own app where the post is finished this time (a
 * TikTok draft, ADR-126), or that this window does not choose it.
 */
export type CoverSaying =
  | `own.${CoverPick['mode']}`
  | `shared.${CoverPick['mode']}`
  | 'firstFrame'
  | 'needsPicture'
  | 'momentOnly'
  | 'inApp'
  | 'soon'
  | 'none';

export function coverSaying(platform: PublishingPlatform, covers: Covers, hasPreview: boolean, finishedInApp = false): CoverSaying {
  if (finishedInApp) return 'inApp';
  if (!isCoverPlatform(platform)) return coverTaking(platform) === 'soon' ? 'soon' : 'none';
  const { pick, from } = resolveCover(platform, covers, hasPreview);
  if (from !== 'fallback') return `${from}.${pick.mode}`;
  if (platform === 'pinterest') return pick.mode === 'frame' ? 'firstFrame' : 'needsPicture';
  return 'momentOnly';
}
