import type { Metadata } from 'next';

import { isFailure } from '@/lib/action-result';
import { listAccounts } from '@/lib/publishing/accounts';
import { shownAccountName } from '@/lib/publishing/platforms';
import { recentPublications } from '@/lib/publishing/publications';

import { session } from '../engines/access';

import type { PublishingFeed } from './publishing-feed';
import { RunsView } from './runs-view';

export const metadata: Metadata = { title: 'Processing — UwUMat9' };

/** How many publications the page reads: what it lists is chosen from them (`feedRows`). */
const FEED_READ = 40;

/**
 * The organisation's publishing as the page lists it (ADR-122): its accounts by name, never their tokens, and its
 * publications as a page may see them, for anyone in it. `unread` when a read failed, which the page says where the
 * list would stand, so a post just scheduled is not taken for gone; the server has logged why. Null for nobody
 * signed in to a workspace.
 */
async function readFeed(): Promise<PublishingFeed | 'unread' | null> {
  const s = await session();
  if (isFailure(s)) return null;
  const [accounts, publications] = await Promise.all([listAccounts(s.orgId), recentPublications(s.orgId, FEED_READ)]);
  if (isFailure(accounts) || isFailure(publications)) return 'unread';
  return {
    accounts: accounts.map((account) => ({ id: account.id, platform: account.platform, name: shownAccountName(account) })),
    publications,
  };
}

export default async function RunsPage() {
  return <RunsView publishing={await readFeed()} />;
}
