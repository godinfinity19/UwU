import 'server-only';

import { grantsInForce } from '@/lib/entitlements/grants';
import { holdingsOf, type Holding } from '@/lib/entitlements/holdings';
import { installsOf } from '@/lib/entitlements/installs';
import { ledgerOf } from '@/lib/entitlements/store';

/**
 * What the billing page says an organization holds: its grants in force; `unread` when they could not be read, which
 * the page says in the customer's words; or `null`, no section at all, for an organization that was granted nothing and
 * on a database that has no such record yet (0034, 0052), which the server's log says in one line.
 */
export type RightsShown = readonly Holding[] | 'unread' | null;

export async function rightsShown(org: string, now: number = Date.now()): Promise<RightsShown> {
  const rights = await ledgerOf(org);
  if (!rights.ok) return rights.why === 'absent' ? null : 'unread';
  if (grantsInForce(rights.ledger, org, now).length === 0) return null;
  const read = await installsOf(org);
  if (!read.ok) return read.why === 'absent' ? null : 'unread';
  return holdingsOf({ ledger: rights.ledger, org, now, installed: read.installed });
}
