import type { PublishingAccount } from '@/lib/publishing/accounts';
import { youtubeChannelLink } from '@/lib/youtube/ids';

/** Which of an organisation's YouTube accounts may be asked about a video, and which one made it. Pure. */

const isYoutube = (account: PublishingAccount): boolean => account.platform === 'youtube';

/** The ids of the accounts whose sign-in works, in the one order every request that asks YouTube shares. */
export function askableChannels(accounts: readonly PublishingAccount[]): readonly string[] {
  return accounts
    .filter((account) => isYoutube(account) && account.status === 'connected')
    .map((account) => account.id)
    .sort();
}

/**
 * The account whose channel made a video, whether its sign-in still works or not. An account's page is its channel's
 * (`accountLinkOf`), so equal pages are one channel; a video YouTube names no channel for is nobody's.
 */
export function channelThatMade(accounts: readonly PublishingAccount[], channelId: string | null): PublishingAccount | undefined {
  const page = channelId === null ? null : youtubeChannelLink(channelId);
  return page === null ? undefined : accounts.find((account) => isYoutube(account) && account.link === page);
}
