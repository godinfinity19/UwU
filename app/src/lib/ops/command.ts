import { z } from 'zod';

import type { ServerStatus } from '@/lib/hosting/port';

import { parseBody } from './json-body';
import type { SignedWire } from './signature';

/**
 * ── Rust Ops' hosting command, the wire (ADR-190) ───────────────────────────
 *
 * What Rust Ops sends the product's hosting door and what the door answers, in a version 1 envelope both sides read
 * strictly: a field neither side names is refused, never passed over. The same valid and refused requests and answers
 * are fixtures both languages read (`runtime/ops/tests/contract/hosting/`), so a word renamed on one side turns the
 * other's tests red. Framework-free.
 */

export const HOSTING_WIRE: SignedWire = {
  context: 'uwu-ops-hosting/v1',
  timestampHeader: 'x-uwu-ops-timestamp',
  signatureHeader: 'x-uwu-ops-signature',
};
/** The largest command the door reads: a create is about 140 bytes. */
export const COMMAND_MAX_BYTES = 2048;
/** The journal's own bound on a command's attempts (`0033`). */
const MOST_ATTEMPTS = 20;

/** A managed server's id as Postgres writes it: an allocation is the server it allocates. */
const allocation = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const order = {
  v: z.literal(1),
  allocation,
  generation: z.number().int().min(1),
  attempt: z.number().int().min(1).max(MOST_ATTEMPTS),
};

const commandSchema = z.discriminatedUnion('command', [
  z.strictObject({ v: z.literal(1), command: z.literal('lookup'), allocation }),
  z.strictObject({ ...order, command: z.literal('create') }),
  z.strictObject({ ...order, command: z.literal('cancel') }),
  z.strictObject({ ...order, command: z.literal('reinstall') }),
  z.strictObject({ ...order, command: z.literal('outcome') }),
]);

export type HostingCommand = z.infer<typeof commandSchema>;
/** What became of the reinstall reserved as this attempt: it only asks, and never sends one (ADR-209). */
export type OutcomeCommand = Extract<HostingCommand, { command: 'outcome' }>;
/** A command that orders, ends or wipes a server: it passes the receipt (`0035`) before the provider is called. */
export type OrderCommand = Exclude<HostingCommand, { command: 'lookup' | 'outcome' }>;

/** The command a body holds, or null when it is not exactly a version 1 command. */
export const parseCommand = (body: Uint8Array): HostingCommand | null => parseBody(commandSchema, body);

/**
 * Why an order was refused with nothing done. The journal's: no live reservation for the intent (`unreserved`), or a
 * generation that moved on (`stale`). The record's: no managed server (`no-server`), one without a product or region
 * (`incomplete`), one that is there already (`has-address`), a provider no adapter serves (`provider-unknown`), nothing
 * ordered to end (`not-ordered`), or a read that failed (`unread`). The new host's: the server is on its way to its
 * customer (`held`), or this deployment has no https address or no program to give it for its agent, or a release
 * signer or an image reader it cannot read (`agent-unset`). A reinstall's: this deployment sends none
 * (`reinstall-off`), or the provider does not hold the journal's server, and it alone, under the allocation's name
 * (`mismatch`); asked about afterwards, it never reached the provider and never will (`never-sent`). The provider's: no
 * credentials (`provider-unset`), a refusal (`provider-refused`), or no answer before anything was sent
 * (`provider-unreachable`).
 */
export type Refusal =
  | 'unreserved'
  | 'stale'
  | 'no-server'
  | 'incomplete'
  | 'has-address'
  | 'provider-unknown'
  | 'not-ordered'
  | 'unread'
  | 'held'
  | 'agent-unset'
  | 'reinstall-off'
  | 'mismatch'
  | 'never-sent'
  | 'provider-unset'
  | 'provider-refused'
  | 'provider-unreachable';

/**
 * An order's answer: done with the provider's reference, refused with nothing done, or unknown (the provider may have
 * acted). A reinstall asked about afterwards is answered in the same words.
 */
export type OrderAnswer =
  | { readonly v: 1; readonly answer: 'accepted'; readonly reference: string }
  | { readonly v: 1; readonly answer: 'refused'; readonly why: Refusal }
  | { readonly v: 1; readonly answer: 'unknown' };

export const ORDER_ANSWERS = {
  accepted: (reference: string): OrderAnswer => ({ v: 1, answer: 'accepted', reference }),
  refused: (why: Refusal): OrderAnswer => ({ v: 1, answer: 'refused', why }),
  unknown: { v: 1, answer: 'unknown' } as OrderAnswer,
} as const;

/**
 * What the provider holds under an allocation's name: nothing, one server, or several (a person's call). A server says
 * the day its contract ends once it was cancelled, `yyyy-mm-dd`, and `null` while nothing ends it: a cancelled server
 * runs on until then, so that day is how a cancel whose answer was lost is known to have been taken (`W-231`).
 */
export type LookupAnswer =
  | { readonly v: 1; readonly lookup: 'nothing' }
  | { readonly v: 1; readonly lookup: 'server'; readonly reference: string; readonly status: ServerStatus; readonly endsOn: string | null }
  | { readonly v: 1; readonly lookup: 'several' };

export const LOOKUP_ANSWERS = {
  nothing: { v: 1, lookup: 'nothing' } as LookupAnswer,
  server: (reference: string, status: ServerStatus, endsOn: string | null): LookupAnswer => ({ v: 1, lookup: 'server', reference, status, endsOn }),
  several: { v: 1, lookup: 'several' } as LookupAnswer,
} as const;
