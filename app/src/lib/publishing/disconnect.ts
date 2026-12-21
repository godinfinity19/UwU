import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';

import { removeAccount, type Removed } from './accounts';
import { isSignInPlatform, revokeGrant } from './sign-in';

/**
 * One account of the organisation disconnected: its row removed, with the accounts that hang from it and the covers its
 * waiting publications kept (`removeAccount`), and its grant withdrawn where its platform takes a revoke. The account
 * is disconnected once its row is gone, so a revoke that throws is told to the log and answered as the disconnect it
 * is. The caller has checked who may.
 */
export async function disconnectPublishingAccount(orgId: string, accountId: string): Promise<Removed | Failure> {
  const removed = await removeAccount(orgId, accountId);
  if (isFailure(removed)) return removed;
  if (!isSignInPlatform(removed.platform)) return removed;
  try {
    await revokeGrant(removed.platform, removed.tokens);
  } catch (error) {
    console.warn(`[publishing] account ${accountId} was disconnected; its grant at ${removed.platform} could not be revoked`, error);
  }
  return removed;
}
