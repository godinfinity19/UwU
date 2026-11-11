import { z } from 'zod';

import { STAGE_STATES, type ProgressReport, type RunProgress, type Stage } from './model';

/**
 * The two boundaries of a run's progress (ADR-098): what a producer may send,
 * and what the database is trusted to hand back. Unknown members are dropped,
 * so a report can never carry anything but stage names, states and numbers.
 */

/** A run has at most this many stages; a report with more is refused before its elements are read. */
export const MAX_STAGES = 40;

/** A stage's name: lower-case letters, digits and hyphens, from the template's own list. */
const STAGE_ID = /^[a-z][a-z0-9-]{0,31}$/;

const DAY_SECONDS = 86_400;

const stageSchema = z.object({
  id: z.string().regex(STAGE_ID),
  expected: z.number().min(0).max(DAY_SECONDS),
  state: z.enum(STAGE_STATES),
  fraction: z.number().min(0).max(1).optional(),
  elapsed: z.number().min(0).max(2 * DAY_SECONDS).optional(),
  n: z.number().int().min(1).max(99).optional(),
  of: z.number().int().min(1).max(99).optional(),
}) satisfies z.ZodType<Stage>;

const report = {
  seq: z.number().int().min(0).max(1_000_000_000),
  stages: z.array(stageSchema).min(1).max(MAX_STAGES),
};

/** One stage runs at a time, and no two share a name: the media service's own rules (`addons/media/uwu_media/progress.py`). */
const oneAtATime = (value: { stages: readonly Stage[] }): boolean =>
  value.stages.filter((stage) => stage.state === 'running').length <= 1 && new Set(value.stages.map((stage) => stage.id)).size === value.stages.length;

/** What a producer sends inside a run event. Typed as the model's, so what it parses is read-only like the rest. */
export const progressReportSchema: z.ZodType<ProgressReport> = z.object(report).refine(oneAtATime);

/** What the control plane keeps for a run: the newest report, when it arrived, and the highest share reached. */
export const runProgressSchema: z.ZodType<RunProgress> = z
  .object({ ...report, receivedAt: z.iso.datetime({ offset: true }), floor: z.number().min(0).max(1) })
  .refine(oneAtATime);

/** A stored progress as the model's type, or null when there is none or it cannot be read: an unreadable one is no progress. */
export function readRunProgress(stored: unknown): RunProgress | null {
  if (stored === null || stored === undefined) return null;
  const parsed = runProgressSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}
