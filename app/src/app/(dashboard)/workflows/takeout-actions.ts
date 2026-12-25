'use server';

import { z } from 'zod';

import { fail, isFailure, ok, readFailed, type ActionResult, type Failure } from '@/lib/action-result';
import { walkVideos } from '@/lib/automation/find-video';
import { isPickedWaiting } from '@/lib/automation/jobs';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import type { RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import type { VideoChoices, WalkAnswer } from '@/lib/templates/content-repost/find';
import { VIDEO_ID } from '@/lib/youtube/ids';

import { session, type Session } from '../engines/access';
import { startFromVideo } from './clips-actions';

/**
 * ── The Google Takeout way, from the pages ───────────────────────────────────
 *
 * The archive stays on the person's computer: the page asks only for its own channels' videos, a page at a time, and
 * matches them there. Each video picked then starts as any file does (`startFromVideo`). Both actions ask for
 * themselves whether the way is open for the workspace, whatever the page drew.
 */

/** How many steps of a walk one organisation may ask in five minutes. */
const WALK_ALLOWANCE: RateLimitPolicy = { limit: 120, windowMs: 5 * 60_000 };

const walkCursor = z.object({ channel: z.number().int().min(0).max(50), after: z.string().max(80).nullable() });
const videoFromFile = z.object({ from: z.literal('file'), videoId: z.string().regex(VIDEO_ID) });

/** The signed-in person who may start runs, where the way is open for their workspace. */
async function openSession(): Promise<Session | Failure> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  return isDoorOpenFor(s.orgId, 'takeout') ? s : fail('err.invalid');
}

/** The next videos of the connected channels, from `cursor` (`WalkCursor`, or null to begin). */
export async function walkChannels(cursor: unknown): Promise<ActionResult<WalkAnswer>> {
  const from = walkCursor.nullable().safeParse(cursor);
  if (!from.success) return fail('err.invalid');

  const s = await openSession();
  if (isFailure(s)) return s;
  if (!(await withinAllowance(s.orgId, 'takeout-walk', WALK_ALLOWANCE))) return fail('eng.err.tooMany');

  const answer = await walkVideos(s.orgId, from.data, Date.now());
  return isFailure(answer) ? answer : ok(answer);
}

/**
 * Start a run on a video of an archive. One made already is started again only when `again` says the person ticked it,
 * or pressed to start it anyway: a page read before the last start, as a second tab's is, must not make it twice. That
 * word also covers a video whose run still waits or works, so a pull of many never opens the field's window once a
 * video; without it the server refuses as it does everywhere (`startFromVideo`). One that still waits for Google is
 * refused in words of its own, since nothing was started meanwhile.
 */
export async function startFromArchive(installId: string, video: unknown, choices: VideoChoices, again: boolean): Promise<ActionResult<{ runId: string }>> {
  const named = videoFromFile.safeParse(video);
  if (!named.success) return fail('err.invalid');

  const s = await openSession();
  if (isFailure(s)) return s;

  if (again !== true) {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from('channel_videos').select('run_id').eq('org_id', s.orgId).eq('video_id', named.data.videoId);
    if (error) return readFailed('takeout start', 'channel_videos', error);
    if (data.some((row) => row.run_id !== null)) return fail('takeout.err.already');
    const waits = await isPickedWaiting(s.orgId, named.data.videoId);
    if (waits !== false) return waits === true ? fail('takeout.err.waits') : waits;
  }
  return startFromVideo(installId, video, { ...choices, evenIfRunning: again === true });
}
