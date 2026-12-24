import { z } from 'zod';

/**
 * The plan as it arrives: text a model wrote, so untrusted. It is bounded before it is parsed and read strictly. The
 * only way to a `Plan` from outside is `readPlan`; what a plan may do is `checkPlan`'s to judge. It names no
 * organisation: that comes from the caller's trusted context.
 */

export const MOST_PLAN_LENGTH = 32_000;

const name = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const reference = z.string().min(1).max(64);
const port = z.string().min(1).max(32);
const value = z.union([z.string().max(200), z.number().int(), z.boolean(), z.array(z.string().max(64)).max(16)]);
const settings = z
  .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,31}$/), value)
  .refine((record) => Object.keys(record).length <= 16);

const step = z.strictObject({
  id: name,
  capability: z.string().min(1).max(64),
  version: z.number().int().positive(),
  settings,
  connection: reference.optional(),
  destination: reference.optional(),
});

const planSchema = z.strictObject({
  schema: z.literal(1),
  id: name,
  revision: z.number().int().positive(),
  name: z.string().min(1).max(120),
  // far above what a plan may hold, so that too long a plan is told as such and not as unreadable
  steps: z.array(step).min(1).max(64),
  links: z.array(z.strictObject({ from: name, to: name, input: port })).max(128),
});

export type Plan = z.infer<typeof planSchema>;
export type PlanStep = Plan['steps'][number];
export type PlanLink = Plan['links'][number];

export type ReadPlan =
  | { readonly ok: true; readonly plan: Plan }
  | { readonly ok: false; readonly findings: readonly [{ readonly code: 'malformed' }] };

const MALFORMED: ReadPlan = { ok: false, findings: [{ code: 'malformed' }] };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function readPlan(text: string): ReadPlan {
  if (text.length > MOST_PLAN_LENGTH) return MALFORMED;
  const parsed = planSchema.safeParse(parseJson(text));
  return parsed.success ? { ok: true, plan: parsed.data } : MALFORMED;
}
