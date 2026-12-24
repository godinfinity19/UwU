'use server';

import { cookies } from 'next/headers';
import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { isProduction } from '@/lib/env';
import { leaveExport, openExportConsent, readGoogleView, readListed, type GoogleView } from '@/lib/google-way';
import type { Capability } from '@/lib/org/types';
import { CONNECT_COOKIE_TTL_MS } from '@/lib/publishing/connect-state';
import { SIGN_IN_COOKIE, SIGN_IN_PATH } from '@/lib/publishing/sign-in';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import { CHANNEL_ID } from '@/lib/youtube/ids';

import { session, type Session } from '../engines/access';

/**
 * ── The automatic way, from the page (ADR-215) ──────────────────────────────
 *
 * What waits for Google, read by any member; the consent opened, and ended, by whoever may connect the workspace's
 * accounts (`publishing.manage`). Each asks for itself whether the way is open for the workspace.
 */

async function atOpenDoor(capability?: Capability): Promise<Session | Failure> {
  const s = await session(capability);
  if (isFailure(s)) return s;
  return isDoorOpenFor(s.orgId, 'automatic') ? s : fail('google.why.closed');
}

/** The channels Google hands the videos of over, and the videos that wait for it. */
export async function readGoogleWay(): Promise<ActionResult<GoogleView>> {
  const s = await atOpenDoor();
  if (isFailure(s)) return s;
  const view = await readGoogleView(s.orgId, Date.now());
  return isFailure(view) ? view : ok(view);
}

/** Google's own dialog for the channel of a picked video, with a state sealed for its callback alone. */
export async function agreeWithGoogle(videoRowId: string): Promise<ActionResult<{ url: string }>> {
  const s = await atOpenDoor('publishing.manage');
  if (isFailure(s)) return s;
  const row = z.guid().safeParse(videoRowId);
  if (!row.success) return fail('err.invalid');
  const video = await readListed(s.orgId, row.data);
  if (video === null) return fail('clips.err.notOnChannel');
  if (isFailure(video)) return video;

  const opened = await openExportConsent(s, video);
  if ('missing' in opened) {
    console.error(`[google-way] Google’s app is not set up on this installation: ${opened.missing.join(', ')} missing`);
    return fail('pub.err.notSetUp');
  }
  const jar = await cookies();
  // the cookie of the YouTube connection's own callback, which this consent comes back to
  jar.set(SIGN_IN_COOKIE.youtube, opened.sealed, { httpOnly: true, secure: isProduction(), sameSite: 'lax', path: SIGN_IN_PATH.youtube, maxAge: CONNECT_COOKIE_TTL_MS / 1000 });
  return ok({ url: opened.url });
}

/** The person ends the permission for a channel: here and at Google. */
export async function stopGoogle(channelId: string): Promise<ActionResult<GoogleView>> {
  const s = await atOpenDoor('publishing.manage');
  if (isFailure(s)) return s;
  if (typeof channelId !== 'string' || !CHANNEL_ID.test(channelId)) return fail('err.invalid');
  const left = await leaveExport(s.orgId, channelId);
  return left === true ? readGoogleWay() : left;
}
