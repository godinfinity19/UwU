import { PUBLISH_FIELDS } from '@/lib/publishing/options/catalogue';
import { INSTAGRAM, PINTEREST, TIKTOK, VIMEO } from '@/lib/publishing/options/limits';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── One cover for a clip, as far as each platform takes it (the owner's word of 2026-11-18, ADR-122, ADR-151) ──
 *
 * The cover is chosen once, for the clip, and every platform is given as much of it as its API takes. Facebook,
 * Pinterest and YouTube take a picture: a frame drawn from the clip, a picture of the person's, or the cinematic
 * cover the editor painted from the moment the speaker smiles. Instagram takes a picture too (its `cover_url`), and a
 * frame still goes to it as a moment it draws itself. TikTok and Vimeo take only a moment (Vimeo draws it once the
 * video is available, ADR-157): a cinematic cover reaches them as the moment it was painted from, the smile.
 * Snapchat's and X's APIs take none. A platform may be given a cover of its
 * own, which wins over the shared one. Pure and client-safe: the window reads what each platform is sent, and says it,
 * from here.
 */

export type CoverPick =
  | { readonly mode: 'auto' }
  | { readonly mode: 'frame'; readonly atMs: number; readonly image: Blob | null }
  | { readonly mode: 'upload'; readonly image: Blob | null }
  /** painted by the editor from the frame at `atMs`; no image while it is being made, or was held */
  | { readonly mode: 'cinematic'; readonly atMs: number; readonly image: Blob | null };

export const AUTO_COVER: CoverPick = { mode: 'auto' };

/** The platforms whose cover this window chooses. */
export const COVER_PLATFORMS = ['facebook', 'instagram', 'youtube', 'tiktok', 'pinterest', 'vimeo'] as const;
export type CoverPlatform = (typeof COVER_PLATFORMS)[number];

/** The clip's shared cover, and the covers given to one platform alone. */
export type Covers = { readonly shared: CoverPick; readonly own: Readonly<Partial<Record<CoverPlatform, CoverPick>>> };

export const NO_COVERS: Covers = { shared: AUTO_COVER, own: {} };

/** What a platform does with a frame of the clip: takes it as a picture, takes its moment, will take one later, or takes none. */
export type CoverTaking = 'picture' | 'moment' | 'soon' | 'none';

/** How each platform takes a frame of the clip: drawn here as a picture, or as a moment it draws itself. */
const FRAME_AS: Readonly<Record<CoverPlatform, 'picture' | 'moment'>> = {
  facebook: 'picture',
  pinterest: 'picture',
  youtube: 'picture',
  instagram: 'moment',
  tiktok: 'moment',
  vimeo: 'moment',
};

/** The platforms whose API takes a picture as the cover: every one but TikTok and Vimeo, which draw their own from a moment. */
const TAKES_PICTURE: Readonly<Record<CoverPlatform, boolean>> = { facebook: true, pinterest: true, youtube: true, instagram: true, tiktok: false, vimeo: false };

/** The latest moment each platform takes as a cover. */
const LATEST_MS: Readonly<Record<CoverPlatform, number>> = {
  facebook: INSTAGRAM.coverAtMsMax,
  instagram: INSTAGRAM.coverAtMsMax,
  tiktok: TIKTOK.coverAtMsMax,
  vimeo: VIMEO.coverAtMsMax,
  pinterest: PINTEREST.secondsMax * 1000,
  // a YouTube thumbnail is a picture: any frame of the clip may be drawn for it
  youtube: Number.POSITIVE_INFINITY,
};

export function isCoverPlatform(platform: PublishingPlatform): platform is CoverPlatform {
  return Object.hasOwn(FRAME_AS, platform);
}

export function coverTaking(platform: PublishingPlatform): CoverTaking {
  if (isCoverPlatform(platform)) return FRAME_AS[platform];
  // the catalogue says whether the platform's API takes a cover the product does not send yet (ADR-058)
  return PUBLISH_FIELDS[platform].some((field) => field.id === 'cover' && field.state === 'soon') ? 'soon' : 'none';
}

/** Whether a platform's API takes a picture as its cover. */
export const takesPicture = (platform: CoverPlatform): boolean => TAKES_PICTURE[platform];

/** The latest moment a platform takes, in seconds, within the clip's own length. */
export function latestSeconds(platform: CoverPlatform, seconds: number | null): number {
  return Math.max(0, Math.min(seconds ?? 0, LATEST_MS[platform] / 1000));
}

/** What the window can offer: a moment and a cinematic cover need the clip's small copy, a cinematic one the editor too. */
export type CoverMeans = { readonly hasPreview: boolean; readonly canPaint: boolean };

/** The ways the clip's shared cover may be chosen. */
export function sharedModes({ hasPreview, canPaint }: CoverMeans): readonly CoverPick['mode'][] {
  if (!hasPreview) return ['auto', 'upload'];
  return canPaint ? ['auto', 'cinematic', 'frame', 'upload'] : ['auto', 'frame', 'upload'];
}

/**
 * The covers a platform may be given as its own: a Pin has no cover of its own, TikTok and Vimeo take no picture, and
 * the cinematic cover is the clip's, painted once, so it is chosen only as the shared cover.
 */
export function ownModes(platform: CoverPlatform, means: CoverMeans): readonly CoverPick['mode'][] {
  if (!TAKES_PICTURE[platform]) return means.hasPreview ? ['auto', 'frame'] : ['auto'];
  const modes = sharedModes(means).filter((mode) => mode !== 'cinematic');
  return platform === 'pinterest' ? modes.filter((mode) => mode !== 'auto') : modes;
}

/** What a platform is sent, and where it came from: its own cover, the shared one, or what it falls back to. */
export type Resolved = { readonly pick: CoverPick; readonly from: 'own' | 'shared' | 'fallback' };

/** A moment as a platform that draws its own cover takes it: never later than it allows, and with no picture. */
const asMoment = (platform: CoverPlatform, atMs: number): CoverPick => ({ mode: 'frame', atMs: Math.min(atMs, LATEST_MS[platform]), image: null });

export function resolveCover(platform: CoverPlatform, covers: Covers, hasPreview: boolean): Resolved {
  const own = covers.own[platform];
  if (own) return { pick: own, from: 'own' };
  // a cinematic cover not made yet (being painted, held, or never asked for) sends what nothing chosen sends
  const shared = covers.shared.mode === 'cinematic' && covers.shared.image === null ? AUTO_COVER : covers.shared;
  if (shared.mode === 'frame') return FRAME_AS[platform] === 'moment' ? { pick: asMoment(platform, shared.atMs), from: 'shared' } : { pick: shared, from: 'shared' };
  if (shared.mode === 'upload' || shared.mode === 'cinematic') {
    if (TAKES_PICTURE[platform]) return { pick: shared, from: 'shared' };
    // a picture cannot be handed to TikTok or Vimeo: a cinematic cover reaches them as the moment it was painted from
    return shared.mode === 'cinematic' ? { pick: asMoment(platform, shared.atMs), from: 'fallback' } : { pick: AUTO_COVER, from: 'fallback' };
  }
  if (platform === 'pinterest') {
    // a Pin is refused without a cover: the clip's first frame, or a picture where the clip kept no small copy
    return { pick: hasPreview ? { mode: 'frame', atMs: 0, image: null } : { mode: 'upload', image: null }, from: 'fallback' };
  }
  return { pick: shared, from: 'shared' };
}

/** Whether a cover is a picture ready to be sent: a frame drawn, a picture picked, or a cinematic cover made. */
export const hasPicture = (cover: CoverPick): boolean => cover.mode !== 'auto' && cover.image !== null;

/** Whether a platform's frame still has to be drawn before it can be sent: one it takes as a picture and has none of yet. */
export function needsDrawing(platform: CoverPlatform, pick: CoverPick): boolean {
  return FRAME_AS[platform] === 'picture' && pick.mode === 'frame' && pick.image === null;
}

/** Whether a platform that takes a picture will have one when the clip is sent: one ready, or a frame the window can still draw. */
export function willHavePicture(platform: CoverPlatform, covers: Covers, hasPreview: boolean): boolean {
  const { pick } = resolveCover(platform, covers, hasPreview);
  return hasPicture(pick) || (hasPreview && needsDrawing(platform, pick));
}

/**
 * The picture a platform is sent as its cover, when it is sent one: Facebook, Pinterest, YouTube and Instagram take
 * one, and Instagram only a picture chosen or painted (a frame goes to it as its moment). Null when the platform draws
 * its own, or chooses its own; `draw` when the frame is drawn at the moment of sending.
 */
export function pictureFor(platform: CoverPlatform, covers: Covers, hasPreview: boolean): Blob | 'draw' | null {
  if (!TAKES_PICTURE[platform]) return null;
  const { pick } = resolveCover(platform, covers, hasPreview);
  if (pick.mode === 'auto') return null;
  if (pick.mode === 'frame') return FRAME_AS[platform] === 'moment' ? null : (pick.image ?? (hasPreview ? 'draw' : null));
  return pick.image;
}

/** The platforms that are sent a moment of the clip to draw their cover from. */
export type MomentPlatform = 'instagram' | 'tiktok' | 'vimeo';

/** The moment a platform that draws its own cover is sent: the moment of a frame, or of a cinematic cover for TikTok and Vimeo. */
export function momentOf(platform: MomentPlatform, covers: Covers, hasPreview: boolean): number | null {
  const { pick } = resolveCover(platform, covers, hasPreview);
  return pick.mode === 'frame' ? pick.atMs : null;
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
  | 'smileMoment'
  | 'inApp'
  | 'soon'
  | 'none';

export function coverSaying(platform: PublishingPlatform, covers: Covers, hasPreview: boolean, finishedInApp = false): CoverSaying {
  if (finishedInApp) return 'inApp';
  if (!isCoverPlatform(platform)) return coverTaking(platform) === 'soon' ? 'soon' : 'none';
  const { pick, from } = resolveCover(platform, covers, hasPreview);
  if (from !== 'fallback') return `${from}.${pick.mode}`;
  if (platform === 'pinterest') return pick.mode === 'frame' ? 'firstFrame' : 'needsPicture';
  return pick.mode === 'frame' ? 'smileMoment' : 'momentOnly';
}
