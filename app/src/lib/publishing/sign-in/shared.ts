import 'server-only';

import { isFailure } from '@/lib/action-result';

import { keepSignedInAccount, type SignedInAccount } from '../accounts';
import { platformLogLine, type PlatformError, type PlatformResult } from '../platform-error';
import { tellSignInFailed } from '../telling';

import type { SignInOutcome, SignInPlatform, Who } from './types';

/** A refusal on the way back, told in the platform's own words, and what the person reads for it. */
export function failedAt(platform: SignInPlatform, where: string, error: PlatformError): SignInOutcome {
  tellSignInFailed(platform, where, error);
  return 'failed';
}

/** The account kept with both its tokens sealed; connected again, it takes the new ones. */
export async function keptAs(who: Who, account: SignedInAccount): Promise<SignInOutcome> {
  const kept = await keepSignedInAccount(who.orgId, who.userId, account);
  return isFailure(kept) ? 'failed' : 'connected';
}

/** A revoke's refusal written to the server's log; nothing waits on it. */
export async function revokedOrLogged(platform: SignInPlatform, revoked: Promise<PlatformResult<void>>): Promise<void> {
  const answer = await revoked;
  if (!answer.ok) console.warn(`[publishing] a ${platform} grant was not revoked: ${platformLogLine(answer.error)}`);
}
