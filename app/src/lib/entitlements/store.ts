import 'server-only';

import { z } from 'zod';

import { areTestGrantsAllowed } from '@/lib/env';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ABSENT_CODES, UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import { TEMPLATE_ORDER } from '@/lib/templates/catalog';
import type { GrantEventRow } from '@/types/db';

import { foldGrants, isSameEvent, REVOKE_REASONS, type GrantEvent, type Ledger } from './grants';
import { TIER_ORDER } from './tiers';

/**
 * The record rights are folded from (ADR-189, migration 0034, W-222 (a) (b) (d)): the one door between the grant
 * events an adapter delivers and the table that keeps them. An event is parsed here, every text and list bounded, so
 * no adapter can record what the fold cannot read; the table holds a key once and grants a grant id once, so a
 * delivery repeated from two isolates at once is caught by the database, not by a memory; a grant id is one namespace
 * across organisations (ADR-184), so an event that another organisation's grant shows to be misrouted is refused or
 * reported at the door; and an organisation's rights are folded from its own events only, in the order they were
 * recorded. A grant from the test source is refused here unless this installation's setting allows it. Who may record
 * any other event is the caller's to decide: a provider whose signature, amount and account were checked, once a paid
 * source exists.
 */

/** A key or a grant id is 1 to 200 characters, as the table's own checks say (0034). */
const MOST_ID_LENGTH = 200;
/** Far above any package sold (a tier holds 1, 3 or 9 units): a bound keeps a slip from becoming room without end. */
const MOST_UNITS = 1_000;
/** The most events an organisation's rights are folded from. Its read asks one more, under PostgREST's cap of 1,000. */
export const MOST_EVENTS = 500;

const id = z.string().min(1).max(MOST_ID_LENGTH);
const moment = z.number().int().nonnegative();
const products = z.array(z.enum(TEMPLATE_ORDER)).max(TEMPLATE_ORDER.length);
const allowance = z.strictObject({ ceiling: z.enum(TIER_ORDER), units: z.number().int().min(0).max(MOST_UNITS) }).nullable();
const head = { key: id, org: z.uuid(), grant: id };

const eventSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('granted'), ...head, products, allowance, source: z.literal('test'), endsAt: moment.nullable() }),
  z.strictObject({ kind: z.literal('changed'), ...head, from: moment, products, allowance }),
  z.strictObject({ kind: z.literal('revoked'), ...head, reason: z.enum(REVOKE_REASONS) }),
]) satisfies z.ZodType<GrantEvent>;

const COLUMNS = 'key, org_id, grant_id, kind, body';
type StoredEvent = Pick<GrantEventRow, 'key' | 'org_id' | 'grant_id' | 'kind' | 'body'>;

export type Recording =
  | { readonly kind: 'recorded' }
  /** the same event delivered again under the key it was recorded with: nothing is written twice */
  | { readonly kind: 'repeat' }
  /**
   * `malformed`: not an event the record keeps; `test-source`: a grant nobody paid for, on an installation that does not
   * allow one; `conflict`: its key names another event, or its grant was granted
   */
  | { readonly kind: 'refused'; readonly why: 'malformed' | 'test-source' | 'conflict' }
  /** the database did not answer: the same event may be sent again, since a repeat is recognised */
  | { readonly kind: 'unwritten' };

export type LedgerRead =
  | { readonly ok: true; readonly ledger: Ledger }
  /**
   * `absent`: this database has no such record yet (0034), so nobody was granted anything; `unread`: it did not answer;
   * `too-many` and `malformed`: the record cannot be folded, and it is reported
   */
  | { readonly ok: false; readonly why: 'absent' | 'unread' | 'too-many' | 'malformed' };

function storedOf(event: GrantEvent): StoredEvent {
  const { key, org, grant, kind, ...body } = event;
  return { key, org_id: org, grant_id: grant, kind, body };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A stored row read back as its event, with the schema it was written by; `null` for a row it does not hold. */
function eventOf(row: StoredEvent): GrantEvent | null {
  if (!isPlainObject(row.body)) return null;
  const parsed = eventSchema.safeParse({ ...row.body, kind: row.kind, key: row.key, org: row.org_id, grant: row.grant_id });
  return parsed.success ? parsed.data : null;
}

/**
 * Whether another organisation's events claim this event's grant: for a change or a revoke, whether another
 * organisation was granted it; for a grant, whether another organisation's events name it already. Only that such an
 * event exists is read, never what it says; `null` when the database did not answer.
 */
async function isClaimedElsewhere(event: GrantEvent): Promise<boolean | null> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a grant id is one namespace across organisations (ADR-184); only whether another organisation's event names it is read
  const elsewhere = admin.from('grant_events').select('id').eq('grant_id', event.grant).neq('org_id', event.org);
  const { data, error } = await (event.kind === 'granted' ? elsewhere : elsewhere.eq('kind', 'granted')).limit(1);
  if (error !== null) {
    console.warn(`[entitlements] grant event ${event.key} of ${event.org} unwritten: its grant could not be looked up: ${error.code}`);
    return null;
  }
  return data.length > 0;
}

function reportMisrouted(event: GrantEvent, outcome: 'refused' | 'recorded'): void {
  const line = `[entitlements] grant event ${event.key} of ${event.org} ${outcome}: another organisation's events name its grant ${event.grant}`;
  reportServerTrouble('entitlements.foreign', line, 'error', { kind: event.kind });
}

/** A test grant where none is allowed. A change or a revoke names no source: a grant already given can still be ended. */
function isUnpaid(event: GrantEvent): boolean {
  return event.kind === 'granted' && event.source === 'test' && !areTestGrantsAllowed();
}

/**
 * Records one grant event, once: an event delivered again is a repeat, a key that names another event is refused, and
 * so is a change or a revoke whose grant another organisation was granted. A grant is recorded even when another
 * organisation's events name it already, as ADR-184 holds a misrouted revoke never blocks its grant. Whatever another
 * organisation's events made of it, recorded or refused, is reported; a repeat was reported when it was first recorded.
 */
export async function recordGrant(input: unknown): Promise<Recording> {
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) return { kind: 'refused', why: 'malformed' };
  const event = parsed.data;
  if (isUnpaid(event)) {
    console.warn(`[entitlements] grant event ${event.key} of ${event.org} refused: this installation takes no grant from the test source`);
    return { kind: 'refused', why: 'test-source' };
  }
  const claimed = await isClaimedElsewhere(event);
  if (claimed === null) return { kind: 'unwritten' };
  const recording: Recording = claimed && event.kind !== 'granted' ? { kind: 'refused', why: 'conflict' } : await insertOnce(event);
  if (claimed && (recording.kind === 'recorded' || recording.kind === 'refused')) reportMisrouted(event, recording.kind);
  return recording;
}

async function insertOnce(event: GrantEvent): Promise<Recording> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('grant_events').insert(storedOf(event));
  if (error === null) return { kind: 'recorded' };
  if (error.code === UNIQUE_VIOLATION) return settleTaken(event);
  console.warn(`[entitlements] grant event ${event.key} of ${event.org} unwritten: ${error.code} ${error.message}`);
  return { kind: 'unwritten' };
}

/**
 * A refused insert, told apart by what the organisation itself recorded under the key: the same event is a repeat, and
 * anything else (other contents, a key or a grant id another event holds) a conflict. Another organisation's events
 * are never read, so its key and its grant are told apart from this one's by nothing but the refusal.
 */
async function settleTaken(event: GrantEvent): Promise<Recording> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('grant_events').select(COLUMNS).eq('org_id', event.org).eq('key', event.key).maybeSingle();
  if (error !== null) {
    console.warn(`[entitlements] grant event ${event.key} of ${event.org} unwritten: its key could not be read back: ${error.code}`);
    return { kind: 'unwritten' };
  }
  const recorded = data === null ? null : eventOf(data);
  if (recorded !== null && isSameEvent(recorded, event)) return { kind: 'repeat' };
  const why = data === null ? 'its key or its grant id is another event’s' : 'its key was recorded with other contents';
  console.warn(`[entitlements] grant event ${event.key} of ${event.org} refused: ${why}`);
  return { kind: 'refused', why: 'conflict' };
}

function cannotFold(org: string, why: 'too-many' | 'malformed', detail: string): LedgerRead {
  const line = `[entitlements] the grant events of ${org} cannot be folded: ${detail}`;
  reportServerTrouble('entitlements.ledger', line, 'error', { why });
  return { ok: false, why };
}

/**
 * The rights of one organisation, folded from its own events in the order they were recorded. A row that does not
 * parse fails the whole read rather than be skipped, since a skipped revoke would leave a right standing.
 */
export async function ledgerOf(org: string): Promise<LedgerRead> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('grant_events')
    .select(COLUMNS)
    .eq('org_id', org)
    .order('id', { ascending: true })
    .limit(MOST_EVENTS + 1);
  if (error !== null) {
    console.warn(`[entitlements] the grant events of ${org} could not be read: ${error.code}`);
    return { ok: false, why: ABSENT_CODES.has(error.code) ? 'absent' : 'unread' };
  }
  if (data.length > MOST_EVENTS) return cannotFold(org, 'too-many', `more than ${MOST_EVENTS} events`);
  const events: GrantEvent[] = [];
  for (const row of data) {
    const event = eventOf(row);
    if (event === null) return cannotFold(org, 'malformed', `the event ${row.key} does not parse`);
    events.push(event);
  }
  return { ok: true, ledger: foldGrants(events) };
}
