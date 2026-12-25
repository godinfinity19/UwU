'use server';

import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import { findVideo } from '@/lib/automation/find-video';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import type { RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import type { FindAnswer } from '@/lib/templates/content-repost/find';
import { VIDEO_ID } from '@/lib/youtube/ids';

import { session } from '@/lib/org/session';

/**
 * ── The search for a file's video, from the pages ────────────────────────────
 *
 * The page reads what a file is (name, size, length) before anything is sent, and asks here for the video of a
 * connected channel it is, a page of a list at a time (`lib/automation/find-video.ts`). Searching is the first step
 * of starting a run: `workflows.manage`. A search spends the installation's YouTube quota, so one organisation's
 * requests are counted.
 */

/** How many steps of a search one organisation may ask in five minutes. */
const SEARCH_ALLOWANCE: RateLimitPolicy = { limit: 120, windowMs: 5 * 60_000 };

const fileFacts = z.object({
  name: z.string().min(1).max(1024),
  sizeBytes: z.number().int().positive(),
  durationMs: z.number().int().min(0).nullable(),
});

const studioMatch = z.object({
  videoId: z.string().regex(VIDEO_ID),
  accountId: z.guid(),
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

  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  if (!(await withinAllowance(s.orgId, 'find', SEARCH_ALLOWANCE))) return fail('eng.err.tooMany');

  const answer = await findVideo(s.orgId, facts.data, from.data, Date.now());
  return isFailure(answer) ? answer : ok(answer);
}
