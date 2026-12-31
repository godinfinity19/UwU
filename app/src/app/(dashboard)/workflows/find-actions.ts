'use server';

import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { findVideo } from '@/lib/automation/find-video';
import { readLinkedVideo } from '@/lib/automation/linked-video';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import type { RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import type { FindAnswer, LinkAnswer } from '@/lib/templates/content-repost/find';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';
import { provenVideo } from '@/lib/templates/content-repost/proven-video';
import { VIDEO_ID } from '@/lib/youtube/ids';

import { session } from '@/lib/org/session';

/**
 * ── Which video a start is for, from the pages ───────────────────────────────
 *
 * The page reads what a file is (name, size, length) before anything is sent, and asks here for the video of a
 * connected channel it is, a page of a list at a time (`lib/automation/find-video.ts`). A person who names the video
 * first, by its link or on the channel's list, asks whose the link's video is (`linked-video.ts`) and then whether
 * their file is that one video (`proven-video.ts`, the rule a start uses). All three are the first step of starting a
 * run, `workflows.manage`, and spend the installation's YouTube quota, so one organisation's requests are counted
 * together.
 */

/** How many of these one organisation may ask in five minutes. */
const SEARCH_ALLOWANCE: RateLimitPolicy = { limit: 120, windowMs: 5 * 60_000 };

const fileFacts = z.object({
  name: z.string().min(1).max(1024),
  sizeBytes: z.number().int().positive(),
  durationMs: z.number().int().min(0).nullable(),
});

const namedVideo = z.object({ videoId: z.string().regex(VIDEO_ID), accountId: z.guid() });

const studioMatch = namedVideo.extend({
  title: z.string().max(300),
  picture: z.string().startsWith('/api/channel-videos/').max(200).nullable(),
});

const findCursor = z.object({
  channel: z.number().int().min(0).max(50),
  after: z.string().max(80).nullable(),
  studio: z.array(studioMatch).max(2),
  length: z.boolean(),
});

/** The next step of a search for `file` (`FileFacts`), from `cursor` (`FindCursor`, or null to begin). */
export async function findOwnVideo(file: unknown, cursor: unknown): Promise<ActionResult<FindAnswer>> {
  const facts = fileFacts.safeParse(file);
  const from = findCursor.nullable().safeParse(cursor);
  if (!facts.success || !from.success) return fail('err.invalid');

  const orgId = await asker();
  if (typeof orgId !== 'string') return orgId;
  const answer = await findVideo(orgId, facts.data, from.data, Date.now());
  return isFailure(answer) ? answer : ok(answer);
}

/**
 * Whose video a pasted `link` names, and whether it can be made. The link is only a name: nothing is read from it.
 * `fromGoogle` is whether the page offers its person the video's file from Google.
 */
export async function readVideoLink(link: unknown, fromGoogle?: unknown): Promise<ActionResult<LinkAnswer>> {
  if (typeof link !== 'string') return fail('err.invalid');
  const videoId = youtubeVideoId(link);
  if (videoId === null) return fail('lts.link.notALink');

  const orgId = await asker();
  if (typeof orgId !== 'string') return orgId;
  const answer = await readLinkedVideo(orgId, videoId, fromGoogle === true);
  return isFailure(answer) ? answer : ok(answer);
}

/** Whether `file` (`FileFacts`) is the one `video` a person chose, with the title YouTube gives it now. A start proves both again. */
export async function checkOwnFile(video: unknown, file: unknown): Promise<ActionResult<{ title: string }>> {
  const named = namedVideo.safeParse(video);
  const facts = fileFacts.safeParse(file);
  if (!named.success || !facts.success) return fail('err.invalid');

  const orgId = await asker();
  if (typeof orgId !== 'string') return orgId;
  const proven = await provenVideo(orgId, { ...named.data, file: facts.data });
  return isFailure(proven) ? proven : ok({ title: proven.facts.title });
}

/** The organisation of a person who may start a run and has asks left, or what stops them. */
async function asker(): Promise<string | Failure> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  return (await withinAllowance(s.orgId, 'find', SEARCH_ALLOWANCE)) ? s.orgId : fail('eng.err.tooMany');
}
