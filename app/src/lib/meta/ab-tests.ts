import 'server-only';

import { z } from 'zod';

import type { AbGoal } from '@/lib/publishing/options/limits';

import { graphCall, metaFail, metaOk, type MetaAuth, type MetaResult } from './graph';

/**
 * ── A Facebook Reel tested against other versions of itself ─────────────────
 *
 * The A/B Testing API for Reels and Videos (Graph API v27.0): two to four versions uploaded to the Page as drafts,
 * then `POST /{page}/ab_tests` with the ids, the control, the goal and how long it runs (30 minutes to a week).
 * Meta shows each version to part of the audience, declares the one that did best by the goal
 * (`test_insights.declared_winning_video`) and publishes it. It needs `pages_manage_engagement` and
 * `pages_read_user_content` besides publishing's own permissions (ADR-117). Ids travel as strings: a Facebook id
 * can be longer than a JavaScript number holds exactly.
 */

const NUMERIC_ID = /^[0-9]{1,30}$/;

export type AbTestInput = {
  readonly pageId: string;
  readonly name: string;
  readonly description: string;
  readonly goal: AbGoal;
  /** every version's video id, the control's among them */
  readonly videoIds: readonly string[];
  /** the version Meta calls the winner on a tie */
  readonly controlId: string;
  readonly minutes: number;
  /** when the test starts, in milliseconds since the epoch; now when absent */
  readonly startsAt?: number;
};

/** The create call's form, as Meta's guide names its fields. Exported for its tests. */
export function abTestParams(input: AbTestInput): Record<string, string> {
  const params: Record<string, string> = {
    name: input.name,
    description: input.description,
    optimization_goal: input.goal,
    experiment_video_ids: JSON.stringify(input.videoIds),
    control_video_id: input.controlId,
    duration: String(input.minutes * 60),
  };
  if (input.startsAt !== undefined) params.scheduled_experiment_timestamp = String(Math.floor(input.startsAt / 1000));
  return params;
}

/**
 * An id Meta answered with: a string, or a number JSON could read exactly. A number past 2^53 has already lost
 * digits by the time it is parsed, so it is no id at all here (Facebook's video ids are 16 digits today, under it).
 */
const idSchema = z.union([z.string(), z.number().refine((id) => Number.isSafeInteger(id), 'an id past what a number holds')]).transform((id) => String(id));
const createdAnswer = z.object({ id: idSchema });

/** An A/B test of a Page's draft versions; the answer is its id. */
export async function createAbTest(input: AbTestInput, auth: MetaAuth): Promise<MetaResult<{ id: string }>> {
  const ids = [input.pageId, input.controlId, ...input.videoIds];
  if (!ids.every((id) => NUMERIC_ID.test(id))) return metaFail({ kind: 'malformed', detail: 'An id was not one.' });
  if (!input.videoIds.includes(input.controlId)) return metaFail({ kind: 'malformed', detail: 'The control was not one of the versions.' });
  const created = await graphCall({ method: 'POST', path: `/${input.pageId}/ab_tests`, params: abTestParams(input), auth }, createdAnswer);
  if (!created.ok) return created;
  return NUMERIC_ID.test(created.value.id) ? metaOk({ id: created.value.id }) : metaFail({ kind: 'malformed', detail: 'Meta gave a test id that is not one.' });
}

const testAnswer = z.object({
  publish_status: z.string().max(40).optional(),
  // a winner that cannot be read exactly reads as none yet: the test is asked again, never a wrong video linked
  test_insights: z.object({ declared_winning_video: idSchema.optional().catch(undefined) }).partial().nullable().optional(),
});

/** Where an A/B test stands: the winner once Meta has declared one, and null until then. */
export async function readAbTest(testId: string, auth: MetaAuth): Promise<MetaResult<{ winner: string | null }>> {
  if (!NUMERIC_ID.test(testId)) return metaFail({ kind: 'malformed', detail: 'A test id was not one.' });
  const read = await graphCall({ method: 'GET', path: `/${testId}`, params: { fields: 'publish_status,test_insights' }, auth }, testAnswer);
  if (!read.ok) return read;
  const winner = read.value.test_insights?.declared_winning_video ?? null;
  return metaOk({ winner: winner !== null && NUMERIC_ID.test(winner) ? winner : null });
}
