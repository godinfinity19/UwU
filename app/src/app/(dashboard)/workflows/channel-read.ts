import type { Failure, Found } from '@/lib/action-result';
import type { ChannelAsk, ChannelPage } from '@/lib/automation/channel-page';
import { askOnce, askOverHttp } from '@/lib/net/ask-over-http';

/**
 * How long the page waits for a page of a channel's videos. YouTube is asked four things at the most of an ordinary
 * read (a sign-in renewed, the channel, its list, the videos' facts), each given fifteen seconds.
 */
export const CHANNEL_READ_LIMIT_MS = 60_000;

/**
 * A page of a channel's videos, asked over HTTP (`readChannelVideos`, ADR-139, ADR-169): it may wait on YouTube, and as
 * a server action it held the page's publish behind it. It always ends in words. The request is never cut off: the
 * server may be keeping what YouTube has just said, and the next ask finds it kept.
 */
export function readChannelOverHttp(fetcher: typeof fetch, ask: ChannelAsk, tell: (error: unknown) => void): Promise<Found<ChannelPage> | Failure> {
  const asked = new URLSearchParams();
  if (ask.accountId !== null) asked.set('account', ask.accountId);
  if (ask.after !== null) asked.set('after', ask.after);
  return askOnce(CHANNEL_READ_LIMIT_MS, () => askOverHttp(fetcher, `/api/channel-videos?${asked}`, {}, isChannelPage), tell);
}

const isChannelPage = (value: unknown): value is ChannelPage => {
  if (typeof value !== 'object' || value === null) return false;
  const page = value as Partial<Record<keyof ChannelPage, unknown>>;
  return Array.isArray(page.channels) && Array.isArray(page.videos) && typeof page.more === 'boolean';
};
