import 'server-only';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { reportServerTrouble } from '@/lib/observability/server';
import { reachAccount, type ReachableAccount } from '@/lib/publishing/accounts';
import { platformErrorKey, platformLogLine, type PlatformResult } from '@/lib/publishing/platform-error';
import { readOwnedVideo } from '@/lib/youtube/owned-video';
import { judgeOwnership, type OwnedVideo, type OwnerRecord, type OwnershipRefusal } from '@/lib/youtube/ownership';

/**
 * ── The ownership check a YouTube run starts with (ADR-173, plan section 5.3) ─
 *
 * The person names the channel the video is on (one of the organization's connected YouTube accounts). The account
 * is reached in the caller's organization, so another organization's account is not found, and the video is read
 * with that account's own sign-in. YouTube's answer decides (`judgeOwnership`): the person's word is not asked.
 * What passes is the owner record the run keeps, which the file the owner brings is matched against.
 */

/** What the check reads: the port. The YouTube adapters fill it; a test hands its own. */
export type OwnershipReads = {
  readonly reach: (orgId: string, accountId: string) => Promise<ReachableAccount | Failure>;
  readonly read: (token: string, videoId: string) => Promise<PlatformResult<OwnedVideo | null>>;
};

const YOUTUBE_READS: OwnershipReads = { reach: reachAccount, read: readOwnedVideo };

const REFUSAL_KEYS: Readonly<Record<OwnershipRefusal, MessageKey>> = {
  'no-channel': 'clips.err.connectChannel',
  'not-on-channel': 'clips.err.notOnChannel',
  'owner-unconfirmed': 'clips.err.ownerUnconfirmed',
  live: 'clips.why.live-video',
};

/** The owner record of `videoId` on the channel of `accountId`, or what stops it, in words the person can act on. */
export async function checkOwnership(orgId: string, accountId: string, videoId: string, reads: OwnershipReads = YOUTUBE_READS): Promise<OwnerRecord | Failure> {
  const account = await reads.reach(orgId, accountId);
  if (isFailure(account)) return account;
  if (account.platform !== 'youtube') return fail(REFUSAL_KEYS['no-channel']);
  const video = await reads.read(account.token, videoId);
  if (!video.ok) {
    const line = `[clips] YouTube refused the ownership check: ${platformLogLine(video.error)}`;
    console.error(line);
    reportServerTrouble('youtube.ownership', line, video.error.kind === 'expired' ? 'warning' : 'error', { kind: video.error.kind });
    return fail(platformErrorKey(video.error));
  }
  const verdict = judgeOwnership(account.externalId, video.value);
  return verdict.ok ? verdict.record : fail(REFUSAL_KEYS[verdict.refusal]);
}
