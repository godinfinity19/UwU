/**
 * The two YouTube ids the control plane keeps, as YouTube writes them: pure, so a module that names a channel's page or
 * checks a video's id does not pull in the API's calls.
 */

/** A channel id: `UC` and 22 more. */
export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
/** A video id: 11 characters. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** A YouTube channel's own page, from its id; null for an id that is not a channel's. */
export function youtubeChannelLink(channelId: string): string | null {
  return CHANNEL_ID.test(channelId) ? `https://www.youtube.com/channel/${channelId}` : null;
}
