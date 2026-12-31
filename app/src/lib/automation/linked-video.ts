import 'server-only';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import { pictureOf } from '@/lib/google-way/listed';
import { reportServerTrouble } from '@/lib/observability/server';
import { listAccounts, reachAccount } from '@/lib/publishing/accounts';
import { platformErrorKey, platformLogLine } from '@/lib/publishing/platform-error';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import type { ChosenVideo, LinkAnswer, PickedVideo } from '@/lib/templates/content-repost/find';
import { whyNotMade } from '@/lib/templates/content-repost/not-made';
import { eligibilityOf, readVideoFacts, type VideoFacts } from '@/lib/youtube/uploads';

import { listedVideo } from './channel-page';
import { askableChannels, channelThatMade } from './channels';
import { rowOnList } from './row-on-list';

/**
 * ── Whose video a pasted link names ─────────────────────────────────────────
 *
 * A link is a name and nothing more: its id is asked about at the Data API with a connected channel's own sign-in, and
 * nothing is ever read from the link itself (YouTube's developer policies, III.E.1.a). The first connected account
 * asks, and the next one only when the first was shown nothing, since a private video is shown to its own channel
 * alone: one unit an account, one ask in the common case. The answer decides nothing a start relies on: a start takes
 * the file and proves both again (`provenVideo`), or asks YouTube whose the video is again before Google is asked for
 * its file (`startFromChannel`).
 *
 * Where the page offers its person the file from Google and that way is open to the workspace (`isDoorOpenFor`), the
 * video is named as one picked from the list is, with its row: the link still names, and the file still comes from the
 * archive Google makes for its owner (ADR-253).
 */

/**
 * Whose video `videoId` is and whether it can be made, or what kept YouTube from being asked. `fromGoogle` says the page
 * offers its person the file from Google; it opens nothing by itself.
 */
export async function readLinkedVideo(orgId: string, videoId: string, fromGoogle: boolean): Promise<LinkAnswer | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const askable = askableChannels(accounts);
  if (askable.length === 0) return fail('clips.err.connectChannel');

  const shown = await firstShown(orgId, askable, videoId);
  if (shown === null) return { state: 'refused', why: 'not-found' };
  if (isFailure(shown)) return shown;

  const owner = channelThatMade(accounts, shown.channelId);
  if (!owner) return { state: 'refused', why: 'not-yours' };
  // its own channel is here with a sign-in that ended: the video is theirs, and no file of it can be checked until then
  if (owner.status !== 'connected') return fail('pub.err.expired');

  const why = whyNotMade(eligibilityOf(shown), shown.seconds);
  if (why !== null) return { state: 'refused', why };
  const listed = fromGoogle && isDoorOpenFor(orgId, 'automatic') ? await onItsList(orgId, owner.id, shown) : null;
  return { state: 'yours', video: listed ?? (await waitingForFile(orgId, owner.id, shown)) };
}

/** The video as one picked from its channel's list, by whose row Google is asked for its file; null when the list has none to give. */
async function onItsList(orgId: string, accountId: string, shown: VideoFacts): Promise<PickedVideo | null> {
  const { videoId, title, seconds } = shown;
  const rowId = await rowOnList(orgId, accountId, shown);
  return rowId === null ? null : { videoId, accountId, title, picture: pictureOf(rowId), seconds, rowId };
}

/** The video as one whose file its person brings. */
async function waitingForFile(orgId: string, accountId: string, shown: VideoFacts): Promise<ChosenVideo> {
  const { videoId, title, seconds } = shown;
  const listed = await listedVideo(orgId, videoId);
  return { videoId, accountId, title, picture: listed?.picture ?? null, seconds };
}

/**
 * The video as the first account that is shown it sees it; null when none is. An account that could not ask is passed
 * over, and what stopped it is the answer only when nobody was shown the video: it may be on that very channel.
 */
async function firstShown(orgId: string, accountIds: readonly string[], videoId: string): Promise<VideoFacts | null | Failure> {
  let stopped: Failure | null = null;
  for (const accountId of accountIds) {
    const facts = await askedAs(orgId, accountId, videoId);
    if (facts === null) continue;
    if (!isFailure(facts)) return facts;
    stopped ??= facts;
  }
  return stopped;
}

async function askedAs(orgId: string, accountId: string, videoId: string): Promise<VideoFacts | null | Failure> {
  const account = await reachAccount(orgId, accountId);
  if (isFailure(account)) return account;
  const described = await readVideoFacts(account.token, [videoId]);
  if (described.ok) return described.value.find((video) => video.videoId === videoId) ?? null;
  const { error } = described;
  reportServerTrouble('youtube.link', `[link] YouTube refused saying whose a video is: ${platformLogLine(error)}`, error.kind === 'expired' ? 'warning' : 'error', { kind: error.kind });
  return fail(platformErrorKey(error));
}
