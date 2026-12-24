import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';
import type { PublishingPlatform } from '@/types/db';

import { platformLogLine, type PlatformError } from './platform-error';
import type { SignInPlatform } from './sign-in/types';

/** What stops an account from being connected at all, told in one form wherever it is met (ADR-203). */

/** A platform whose app has a setting missing on this installation: nothing of it works until the setting is there. */
export function tellNotSetUp(platform: PublishingPlatform | 'meta', missing: readonly string[]): void {
  reportServerTrouble('publishing.setup', `[publishing] the ${platform} app is not set up on this installation: ${missing.join(', ')} missing`, 'error', { platform });
}

/** A request of ours the platform does not take, or an answer nobody could read: the sign-in is broken for everyone. */
const OURS_TO_FIX: ReadonlySet<PlatformError['kind']> = new Set<PlatformError['kind']>(['rejected', 'malformed']);

/** A platform's refusal on the way back from its own sign-in, in its own words: the person connected nothing. */
export function tellSignInFailed(platform: SignInPlatform | 'meta', where: string, error: PlatformError): void {
  reportServerTrouble('account.sign-in', `[publishing] ${platform} sign-in, ${where}: ${platformLogLine(error)}`, OURS_TO_FIX.has(error.kind) ? 'error' : 'warning', { platform, kind: error.kind });
}
