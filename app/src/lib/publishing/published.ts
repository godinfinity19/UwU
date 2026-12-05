import type { PublishingPlatform } from '@/types/db';

/**
 * Where one run's clips went, as a list of videos shows it (ADR-148): read on the server (`run-publishing.ts`) and
 * handed to the page. Client-safe.
 */
export type RunPublished = {
  /** the platforms a clip of the run is up on, or handed to as a draft, each once */
  readonly went: readonly PublishingPlatform[];
  /** the platforms a clip is on its way to and none is up on yet: held for its time, uploading or being processed */
  readonly waiting: readonly PublishingPlatform[];
  /** how many of the run's publications failed */
  readonly failed: number;
};

export type PublishedByRun = Readonly<Record<string, RunPublished>>;

/** One order for every row of platform logos, so a video's or a clip's logos never trade places between two reads. */
export const PLATFORM_ORDER: readonly PublishingPlatform[] = ['facebook', 'instagram', 'youtube', 'tiktok', 'snapchat', 'x', 'pinterest', 'vimeo'];

/** The platforms named, each once, in the one order. */
export const inPlatformOrder = (platforms: Iterable<PublishingPlatform>): PublishingPlatform[] => {
  const named = new Set(platforms);
  return PLATFORM_ORDER.filter((platform) => named.has(platform));
};
