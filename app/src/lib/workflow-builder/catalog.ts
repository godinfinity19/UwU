import { z } from 'zod';

import type { NeedId } from '@/lib/templates/catalog';

/**
 * ── The capability catalogue ───────────────────────────────────────────────
 *
 * Everything a plan may be made of (`NewVisionRust/MASTER-PLAN.md` §9). A step names a capability and a version from
 * here and can name nothing else: there is no capability that runs code or calls an address the plan writes. Code, not a
 * table, like the template catalogue. Every setting is a closed shape, so no field can carry a command or a URL.
 */

export type ValueType = 'tick' | 'rows' | 'summary' | 'document' | 'receipt';
export type DataClass = 'sheet-rows' | 'report-summary' | 'report-document' | 'approval-request' | 'email-message';
export type DestinationKind = 'email' | 'messaging';

export type Capability = {
  readonly version: number;
  /** input port to the type it takes; every port is required */
  readonly inputs: Readonly<Record<string, ValueType>>;
  readonly output: ValueType;
  readonly reads: readonly DataClass[];
  readonly writes: readonly DataClass[];
  /** the connection a step must name, or `null` when it takes none */
  readonly connection: NeedId | null;
  /** the kinds of destination a step must name one of; empty when it takes none */
  readonly destinations: readonly DestinationKind[];
  readonly settings: z.ZodType;
  readonly worstCaseUnits: number;
  /** it does something outside our server that cannot be taken back */
  readonly externalEffect: boolean;
};

const word = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
const none = { reads: [], writes: [], connection: null, destinations: [], externalEffect: false } as const;

export const CAPABILITIES = {
  'schedule.daily': {
    ...none,
    version: 1,
    inputs: {},
    output: 'tick',
    settings: z.strictObject({
      timezone: z.enum(['Africa/Cairo', 'Asia/Riyadh', 'UTC']),
      at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    }),
    worstCaseUnits: 0,
  },
  'rows.read': {
    ...none,
    version: 1,
    inputs: { tick: 'tick' },
    output: 'rows',
    reads: ['sheet-rows'],
    connection: 'sheets',
    settings: z.strictObject({ maxRows: z.number().int().min(1).max(100) }),
    worstCaseUnits: 1,
  },
  'report.summarise': {
    ...none,
    version: 1,
    inputs: { rows: 'rows' },
    output: 'summary',
    reads: ['sheet-rows'],
    settings: z.strictObject({ fields: z.array(word).min(1).max(8) }),
    worstCaseUnits: 1,
  },
  'report.render': {
    ...none,
    version: 1,
    inputs: { summary: 'summary' },
    output: 'document',
    reads: ['report-summary'],
    settings: z.strictObject({ format: z.enum(['text', 'pdf']) }),
    worstCaseUnits: 1,
  },
  'approval.request': {
    ...none,
    version: 1,
    inputs: { document: 'document' },
    output: 'document',
    reads: ['report-document'],
    writes: ['approval-request'],
    settings: z.strictObject({ approver: z.enum(['owner', 'admin']) }),
    worstCaseUnits: 0,
  },
  'email.send': {
    version: 1,
    inputs: { document: 'document' },
    output: 'receipt',
    reads: ['report-document'],
    writes: ['email-message'],
    connection: 'email',
    destinations: ['email'],
    settings: z.strictObject({ subject: z.string().regex(/^[\p{L}\p{N} .,_-]{1,120}$/u) }),
    worstCaseUnits: 1,
    externalEffect: true,
  },
} as const satisfies Record<string, Capability>;

export type CapabilityId = keyof typeof CAPABILITIES;

/** Only the catalogue's own names: a name an object inherits is not a capability. */
export function isCapabilityId(value: string): value is CapabilityId {
  return Object.hasOwn(CAPABILITIES, value);
}

export function capabilityOf(id: CapabilityId): Capability {
  return CAPABILITIES[id];
}
