import { z } from 'zod';

import { LOCALES } from '@/lib/i18n';

/**
 * What a customer chooses for their daily report, and the rows it is made from, read strictly at the door
 * (`NewVisionRust/MASTER-PLAN.md` §9, second journey). Every choice is one of the product's own: there is no field to
 * compute, no script and no address of a machine.
 */

/** The version of the settings below, which a release's manifest names among those it reads. */
export const SETTINGS_VERSION = 1;

/** The counts a report can sum, in the order it writes them. */
export const SUMMARY_FIELDS = ['orders', 'items', 'returns', 'messages'] as const;
export type SummaryField = (typeof SUMMARY_FIELDS)[number];

const MOST_ROWS = 10_000;
/** With `MOST_ROWS`, a sum stays a whole number JavaScript holds exactly. */
const MOST_COUNTED = 1_000_000_000;

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    // a RangeError is how `Intl` says it knows no such zone
    return false;
  }
}

const settingsSchema = z
  .strictObject({
    v: z.literal(SETTINGS_VERSION),
    timeZone: z.string().max(64).refine(isTimeZone),
    /** the hour on the customer's wall clock the report is due */
    at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    fields: z
      .array(z.enum(SUMMARY_FIELDS))
      .min(1)
      .refine((fields) => new Set(fields).size === fields.length)
      .readonly(),
    locale: z.enum(LOCALES),
    /** `test` reaches nobody; a real destination joins with its own adapter and its own right to send */
    destination: z.strictObject({ kind: z.literal('test'), address: z.string().min(1).max(200) }).readonly(),
  })
  .readonly();

export type ReportSettings = z.output<typeof settingsSchema>;
export type Destination = ReportSettings['destination'];

const counted = z.number().int().min(0).max(MOST_COUNTED);
const rowSchema = z
  .strictObject({ at: z.number().int().nonnegative(), orders: counted, items: counted, returns: counted, messages: counted })
  .readonly() satisfies z.ZodType<Readonly<Record<SummaryField | 'at', number>>>;

/** What the business counted at one moment, in epoch milliseconds. */
export type ReportRow = z.output<typeof rowSchema>;

const rowsSchema = z.array(rowSchema).max(MOST_ROWS).readonly();

/** The settings a value holds, or null when they are not exactly this version's. */
export function readSettings(input: unknown): ReportSettings | null {
  const parsed = settingsSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

/** The rows a value holds, or null when any of them is not one. */
export function readRows(input: unknown): readonly ReportRow[] | null {
  const parsed = rowsSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
