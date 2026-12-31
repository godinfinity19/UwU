import type { PublishingAccount } from '@/lib/publishing/accounts';

/** The ids of the YouTube accounts whose sign-in works, in the one order every request that asks YouTube shares. */
export function askableChannels(accounts: readonly PublishingAccount[]): readonly string[] {
  return accounts
    .filter((account) => account.platform === 'youtube' && account.status === 'connected')
    .map((account) => account.id)
    .sort();
}
