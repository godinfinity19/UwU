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
 * What passes is the owner record the run keeps, which the file the owner brings is matched against, and beside it the
 * video's title and its channel's name from the same answer, so a start asks YouTube once.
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

/** A video YouTube says the channel owns: the record its file is held to, its title and its channel's name. */
export type OwnedSource = { readonly record: OwnerRecord; readonly title: string; readonly channel: string | null };

/** The owner record and the names of `videoId` on the channel of `accountId`, or what stops it, in words the person can act on. */
export async function checkOwnership(orgId: string, accountId: string, videoId: string, reads: OwnershipReads = YOUTUBE_READS): Promise<OwnedSource | Failure> {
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
  if (!verdict.ok) return fail(REFUSAL_KEYS[verdict.refusal]);
  // a video YouTube did not return was refused just above, so the title is always there
  return { record: verdict.record, title: video.value?.title ?? '', channel: video.value?.channelTitle ?? null };
}
