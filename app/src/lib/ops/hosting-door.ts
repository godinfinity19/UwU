import 'server-only';

import { z } from 'zod';

import { contaboHosting } from '@/lib/contabo/adapter';
import { contaboSettings, opsCommandKey } from '@/lib/env';
import { sharedLimiter, UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import type { HostingError, HostingProvider } from '@/lib/hosting/port';
import { callerAddress } from '@/lib/net/caller-address';
import { readCappedBytes } from '@/lib/net/capped-body';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';

import { COMMAND_MAX_BYTES, LOOKUP_ANSWERS, ORDER_ANSWERS, parseCommand, type LookupAnswer, type OrderAnswer, type OrderCommand, type Refusal } from './command';
import { checkSigned, openCommandKey } from './signature';

/**
 * ── Rust Ops' hosting door (ADR-190) ────────────────────────────────────────
 *
 * The one way Rust Ops reaches the hosting provider: a signed command in, through the product's own adapter and
 * credentials, the provider's answer out. Nothing is read before Rust Ops' key is set (a 404), the body has said a
 * length a command fits in and the caller's address is within its knocks; nothing in the database before the command
 * is signed within the minute. An order passes its receipt (`ops_dispatch_once`, `0035`) before the provider is
 * called, so a command repeated, stale or unreserved calls nothing, and every answer after the receipt is a 200:
 * accepted, refused with nothing done, or unknown when the provider may have acted. The organisation, the product, the
 * region and the server to end come from the database, never from the request.
 */

/** A length as a request writes it: digits alone, of a size a number holds exactly. */
const LENGTH = /^\d{1,15}$/;
/**
 * What one address may send in a minute, the number `limits.json` holds for both suites (W-232): Rust Ops steps fifty
 * times a minute and asks at most twice a step, a lookup and an order, so one runner stays under it, and two on one
 * address are slowed by it and still bring every allocation where it should be. The shared counter behind it is the
 * uploads' (`UPLOAD_LIMITER`), so the door's test holds that counter's limit to the same number.
 */
const PER_ADDRESS: RateLimitPolicy = { limit: 120, windowMs: 60_000 };
const NOT_KEPT = { 'cache-control': 'no-store' } as const;
/** The journal's ordinary races: no trouble to tell when an order loses one. */
const QUIET: ReadonlySet<Refusal> = new Set(['stale', 'unreserved']);

/** Why an order's answer is unknown: its receipt was not read, it came twice, the provider holds two, or it may have acted. */
type Unknown = 'receipt' | 'repeat' | 'several' | 'provider';
type Outcome =
  | { readonly answer: 'accepted'; readonly reference: string }
  | { readonly answer: 'refused'; readonly why: Refusal; readonly detail?: string }
  | { readonly answer: 'unknown'; readonly why: Unknown; readonly detail?: string };
type Held<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: Refusal };
/** A managed server's record, as the door reads it in its organisation. */
type ServerRecord = { readonly provider: string; readonly region: string | null; readonly plan: string | null };

const accepted = (reference: string): Outcome => ({ answer: 'accepted', reference });
const refused = (why: Refusal, detail?: string): Outcome => ({ answer: 'refused', why, detail });
const unknown = (why: Unknown, detail?: string): Outcome => ({ answer: 'unknown', why, detail });

const answered = (body: OrderAnswer | LookupAnswer): Response => Response.json(body, { headers: NOT_KEPT });
const failed = (status: number, error: string): Response => Response.json({ v: 1, error }, { status, headers: NOT_KEPT });

/** The name a server is ordered under at the provider: its allocation's, so an order whose answer was lost is found by it. */
const nameOf = (allocation: string): string => `uwu-${allocation}`;
/** A line for the log at its ordinary level: what the provider made or said for which intent, kept beside the receipt. */
// eslint-disable-next-line no-console -- reason: a command that went through is written down too, at info, not as a warning
const note = (line: string): void => console.info(line);
const detailOf = (error: HostingError): string => ('detail' in error ? error.detail : error.kind);
/** Why the provider did nothing: it was not heard or not understood (`provider-unreachable`), or it said no. */
const refusalOf = (error: HostingError): Refusal =>
  error.kind === 'unreachable' || error.kind === 'malformed' || error.kind === 'unknown' ? 'provider-unreachable' : 'provider-refused';

/** The key text this isolate last told the tracker it could not take, so a wrong key is told once, not each request. */
let toldUnopened: string | null = null;

/** Rust Ops' key, or null to keep the door closed: unset, or set to a text that is no key, which is told once. */
async function commandKey(): Promise<CryptoKey | null> {
  const text = opsCommandKey();
  if (!text) return null;
  const key = await openCommandKey(text);
  if (!key && toldUnopened !== text) {
    toldUnopened = text;
    const line = '[ops.hosting] OPS_COMMAND_KEY holds no Ed25519 public key the door can take; it stays closed';
    console.error(line);
    reportServerTrouble('ops.hosting', line, 'error');
  }
  return key;
}

/** Rust Ops' command answered, for `POST /api/ops/hosting`. */
export async function answerHostingCommand(request: Request, nowMs: number = Date.now()): Promise<Response> {
  const key = await commandKey();
  if (!key) return new Response(null, { status: 404, headers: NOT_KEPT });
  const declared = request.headers.get('content-length');
  if (declared === null || !LENGTH.test(declared)) return failed(411, 'length');
  if (Number(declared) > COMMAND_MAX_BYTES) return failed(413, 'too-large');
  if (!(await withinLimits(`ops-hosting:address:${callerAddress(request.headers)}`, PER_ADDRESS, sharedLimiter(UPLOAD_LIMITER)))) {
    return failed(429, 'knocks');
  }
  const body = await readCappedBytes(request, COMMAND_MAX_BYTES);
  if (!body) return failed(400, 'body');
  const signed = await checkSigned(key, request.headers, body, nowMs);
  if (!signed.ok) return failed(401, signed.why);
  const command = parseCommand(body);
  if (!command) {
    console.warn('[ops.hosting] a signed body is not a version 1 command');
    return failed(400, 'command');
  }
  return command.command === 'lookup' ? answerLookup(command.allocation) : answerOrder(command);
}

/* ── a lookup ────────────────────────────────────────────────────────────── */

/** What the provider holds under the allocation's name. A lookup it could not finish is an error, never "nothing there". */
async function answerLookup(allocation: string): Promise<Response> {
  const org = await organisationOf(allocation);
  if (!org.ok) return failed(503, org.why);
  if (org.value === null) {
    console.warn(`[ops.hosting] ${allocation}:lookup names no allocation`);
    return failed(400, 'allocation');
  }
  const record = await recordOf(org.value, allocation);
  const provider = record.ok ? providerFor(record.value) : record;
  if (!provider.ok) return lookupFailed(allocation, 503, provider.why);
  const found = await provider.value.findServer(nameOf(allocation));
  if (!found.ok) return lookupFailed(allocation, 502, refusalOf(found.error), detailOf(found.error));
  const held = found.value;
  if (held.kind === 'one') {
    const { providerId, status, endsOn } = held.server;
    note(`[ops.hosting] ${allocation}:lookup server ${providerId} ${status}${endsOn ? ` ends ${endsOn}` : ''}`);
    return answered(LOOKUP_ANSWERS.server(providerId, status, endsOn));
  }
  note(`[ops.hosting] ${allocation}:lookup ${held.kind}`);
  return answered(held.kind === 'several' ? LOOKUP_ANSWERS.several : LOOKUP_ANSWERS.nothing);
}

function lookupFailed(allocation: string, status: number, why: Refusal, detail?: string): Response {
  const line = `[ops.hosting] ${allocation}:lookup failed ${why}${detail ? `: ${detail}` : ''}`;
  console.error(line);
  reportServerTrouble('ops.hosting', line, 'error', { command: 'lookup', answer: 'failed', why });
  return failed(status, why);
}

/** The organisation an allocation belongs to, read by the allocation alone. */
async function organisationOf(allocation: string): Promise<Held<string | null>> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a signed command names an allocation, never an organisation; this read finds the allocation's own, and every read after it is scoped by it
  const { data, error } = await admin.from('ops_allocations').select('org_id').eq('server_id', allocation).maybeSingle();
  if (error) return unread('ops_allocations', error);
  return { ok: true, value: data?.org_id ?? null };
}

/* ── an order ────────────────────────────────────────────────────────────── */

/** A create or a cancel: its receipt first, then its record in the receipt's organisation, then the provider. */
async function answerOrder(command: OrderCommand): Promise<Response> {
  const receipt = await receiptOf(command);
  const outcome = receipt.verdict === 'dispatch' ? await carry(command, receipt.org) : passedOver(receipt);
  tell(command, outcome);
  if (outcome.answer === 'accepted') return answered(ORDER_ANSWERS.accepted(outcome.reference));
  return answered(outcome.answer === 'refused' ? ORDER_ANSWERS.refused(outcome.why) : ORDER_ANSWERS.unknown);
}

const receiptSchema = z.tuple([z.object({ verdict: z.enum(['dispatch', 'repeat', 'stale', 'unreserved']), org_id: z.string().nullable() })]);
type Receipt =
  | { readonly verdict: 'dispatch'; readonly org: string }
  | { readonly verdict: 'repeat' | 'stale' | 'unreserved' }
  | { readonly verdict: 'unread'; readonly detail: string };

/**
 * What the receipt says of an order: one statement that finds its intent reserved and current, and adds its row. It may
 * be sent again when the network loses it (ADR-193): asked twice, it adds its row once and answers `repeat`, which is
 * unknown, as a receipt not read is.
 */
async function receiptOf(command: OrderCommand): Promise<Receipt> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .rpc('ops_dispatch_once', {
      p_server: command.allocation,
      p_generation: command.generation,
      p_kind: command.command,
      p_attempt: command.attempt,
    })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  if (error) return { verdict: 'unread', detail: `${error.code ?? ''} ${error.message}`.trim() };
  const parsed = receiptSchema.safeParse(data);
  if (!parsed.success) return { verdict: 'unread', detail: 'an answer the door cannot read' };
  const [{ verdict, org_id: org }] = parsed.data;
  if (verdict !== 'dispatch') return { verdict };
  return org ? { verdict, org } : { verdict: 'unread', detail: 'a dispatch without its organisation' };
}

/** An order the receipt did not let through. A receipt not read may have been added, and a repeat may follow a dispatch. */
function passedOver(receipt: Exclude<Receipt, { verdict: 'dispatch' }>): Outcome {
  if (receipt.verdict === 'unread') return unknown('receipt', receipt.detail);
  return receipt.verdict === 'repeat' ? unknown('repeat') : refused(receipt.verdict);
}

/** An order its receipt let through, carried to the provider its record names. */
async function carry(command: OrderCommand, org: string): Promise<Outcome> {
  const record = await recordOf(org, command.allocation);
  if (!record.ok) return refused(record.why);
  const provider = providerFor(record.value);
  if (!provider.ok) return refused(provider.why);
  return command.command === 'create' ? create(provider.value, record.value, command.allocation) : cancel(provider.value, org, command.allocation);
}

/** A create looks first: a server already named for the allocation is the order, and two are a person's to settle. */
async function create(provider: HostingProvider, record: ServerRecord, allocation: string): Promise<Outcome> {
  if (!record.plan || !record.region) return refused('incomplete');
  const name = nameOf(allocation);
  const found = await provider.findServer(name);
  if (!found.ok) return refused(refusalOf(found.error), detailOf(found.error));
  if (found.value.kind === 'one') return accepted(found.value.server.providerId);
  if (found.value.kind === 'several') return unknown('several');
  const made = await provider.createServer({ productId: record.plan, region: record.region, name });
  return made.ok ? accepted(made.value.providerId) : wrote(made.error);
}

/** A cancel ends the server the journal's accepted create named, in the receipt's organisation. */
async function cancel(provider: HostingProvider, org: string, allocation: string): Promise<Outcome> {
  const ordered = await orderedServer(org, allocation);
  if (!ordered.ok) return refused(ordered.why);
  const ended = await provider.cancelServer(ordered.value);
  return ended.ok ? accepted(ordered.value) : wrote(ended.error);
}

/** A write the provider did not finish: unknown when it may have acted (the port's own word), refused otherwise. */
const wrote = (error: HostingError): Outcome => (error.kind === 'unknown' ? unknown('provider', error.detail) : refused(refusalOf(error), detailOf(error)));

/** The provider's reference of the server the journal's accepted create made for the allocation, in its organisation. */
async function orderedServer(org: string, allocation: string): Promise<Held<string>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('ops_intents')
    .select('provider_ref')
    .eq('org_id', org)
    .eq('server_id', allocation)
    .eq('kind', 'create')
    .eq('outcome', 'accepted')
    .maybeSingle();
  if (error) return unread('ops_intents', error);
  return data?.provider_ref ? { ok: true, value: data.provider_ref } : { ok: false, why: 'not-ordered' };
}

/** One line a command: its intent, its answer and why; an answer a person may need to settle goes to the tracker too. */
function tell(command: OrderCommand, outcome: Outcome): void {
  const said = outcome.answer === 'accepted' ? outcome.reference : `${outcome.why}${outcome.detail ? `: ${outcome.detail}` : ''}`;
  const line = `[ops.hosting] ${command.allocation}:${command.generation}:${command.command}#${command.attempt} ${outcome.answer} ${said}`;
  if (outcome.answer === 'accepted' || (outcome.answer === 'refused' && QUIET.has(outcome.why))) {
    note(line);
    return;
  }
  console.error(line);
  reportServerTrouble('ops.hosting', line, 'error', { command: command.command, answer: outcome.answer, why: outcome.why });
}

/* ── the record and its provider ─────────────────────────────────────────── */

/** The record of `allocation` in `org`: its provider, product and region. */
async function recordOf(org: string, allocation: string): Promise<Held<ServerRecord>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('managed_servers').select('provider, region, plan').eq('org_id', org).eq('id', allocation).maybeSingle();
  if (error) return unread('managed_servers', error);
  return data ? { ok: true, value: data } : { ok: false, why: 'no-server' };
}

/** The adapter of a record's provider, on the credentials the Worker holds. */
function providerFor(record: ServerRecord): Held<HostingProvider> {
  if (record.provider !== 'contabo') return { ok: false, why: 'provider-unknown' };
  const settings = contaboSettings();
  return settings.ok ? { ok: true, value: contaboHosting(settings.credentials) } : { ok: false, why: 'provider-unset' };
}

function unread(table: string, error: { readonly code?: string; readonly message: string }): { readonly ok: false; readonly why: 'unread' } {
  console.error(`[ops.hosting] ${table} could not be read:`, error.code ?? '', error.message);
  return { ok: false, why: 'unread' };
}
