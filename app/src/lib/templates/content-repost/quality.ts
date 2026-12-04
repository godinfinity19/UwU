/**
 * How tall a picture a clips run fetches, in the media service's own words
 * (`addons/media/uwu_media/kinds/clips.py`, `QUALITY_LINES`): `max` takes the
 * video at up to 2160 lines, so every pixel of a clip's 1080 is the video's
 * own; `fast` takes it at up to 1440 and draws it a third larger, for about
 * half the wait; `fhd` takes its Full HD picture, 1080 lines, the lightest
 * download, drawn about 1.8 times larger. Every clip is 1080 by 1920 whichever
 * is chosen. Free of zod and of server code, so the page can import it.
 */
export const CLIPS_QUALITIES = ['max', 'fast', 'fhd'] as const;
export type ClipsQuality = (typeof CLIPS_QUALITIES)[number];

/** What a run fetches when it is not told: the owner's word (2026-11-15) is that the sharpest picture stays there. */
export const DEFAULT_CLIPS_QUALITY: ClipsQuality = 'max';

export function isClipsQuality(value: unknown): value is ClipsQuality {
  return typeof value === 'string' && CLIPS_QUALITIES.some((quality) => quality === value);
}
