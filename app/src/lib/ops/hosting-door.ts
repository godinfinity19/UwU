import 'server-only';

import { z } from 'zod';

import { contaboHosting } from '@/lib/contabo/adapter';
import { contaboSettings, isReinstallOn, opsCommandKey } from '@/lib/env';
import { UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import type { HostingError, HostingProvider, ProviderServer } from '@/lib/hosting/port';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';

import { COMMAND_MAX_BYTES, HOSTING_WIRE, LOOKUP_ANSWERS, ORDER_ANSWERS, parseCommand, type OrderCommand, type OutcomeCommand, type Refusal } from './command';
import { answered, failed, note, readKnock, shut, type DoorBounds } from './door';
import { hideTokens, prepareHost } from './first-boot';
import { reinstallName } from './request-name';
import { checkSigned, openPublicKey, type PublicKey } from './signature';

/**
 * ── Rust Ops' hosting door (ADR-190) ────────────────────────────────────────
 *
 * The one way Rust Ops reaches the hosting provider: a signed command in, through the product's own adapter and
 * credentials, the provider's answer out. Nothing is read before Rust Ops' key is set (a 404), the body has said a
 * length a command fits in and the caller's address is within its knocks; nothing in the database before the command
 * is signed within the minute. An order passes its receipt (`ops_dispatch_once`, `0035`) before the provider is
 * called, so a command repeated, stale or unreserved calls nothing, and every answer after the receipt is a 200:
 * accepted, refused with nothing done, or unknown when the provider may have acted. The organisation, the product, the
 * region and the server to end or wipe come from the database, never from the request.
 */

/**
 * What one address may send in a minute, the number `limits.json` holds for both suites (W-232): Rust Ops steps fifty
 * times a minute and asks at most twice a step, a lookup and an order, so one runner stays under it, and two on one
 * address are slowed by it and still bring every allocation where it should be. The shared counter behind it is the
 * uploads' (`UPLOAD_LIMITER`), so the door's test holds that counter's limit to the same number.
 */
const BOUNDS: DoorBounds = {
  name: 'ops-hosting',
  maxBytes: COMMAND_MAX_BYTES,
  perAddress: { limit: 120, windowMs: 60_000 },
  limiter: UPLOAD_LIMITER,
};
/** The journal's ordinary races: no trouble to tell when an order loses one. */
const QUIET: ReadonlySet<Refusal> = new Set(['stale', 'unreserved', 'held']);

/** Why an order's answer is unknown: its receipt was not read, it came twice, the provider holds two, or it may have acted. */
type Unknown = 'receipt' | 'repeat' | 'several' | 'provider';
type Outcome =
  | { readonly answer: 'accepted'; readonly reference: string }
  | { readonly answer: 'refused'; readonly why: Refusal; readonly detail?: string }
  | { readonly answer: 'unknown'; readonly why: Unknown; readonly detail?: string };
type Held<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: Refusal };
/** A managed server's record, as the door reads it in its organisation. */
type ServerRecord = { readonly provider: string; readonly region: string | null; readonly plan: string | null; readonly hostname: string | null };

const accepted = (reference: string): Outcome => ({ answer: 'accepted', reference });
const refused = (why: Refusal, detail?: string): Outcome => ({ answer: 'refused', why, detail });
const unknown = (why: Unknown, detail?: string): Outcome => ({ answer: 'unknown', why, detail });

/** The name a server is ordered under at the provider: its allocation's, so an order whose answer was lost is found by it. */
const nameOf = (allocation: string): string => `uwu-${allocation}`;
const detailOf = (error: HostingError): string => ('detail' in error ? hideTokens(error.detail) : error.kind);
/** Why the provider did nothing: it was not heard or not understood (`provider-unreachable`), or it said no. */
const refusalOf = (error: HostingError): Refusal =>
  error.kind === 'unreachable' || error.kind === 'malformed' || error.kind === 'unknown' ? 'provider-unreachable' : 'provider-refused';

/** The key text this isolate last told the tracker it could not take, so a wrong key is told once, not each request. */
let toldUnopened: string | null = null;

/** Rust Ops' key, or null to keep the door closed: unset, or set to a text that is no key, which is told once. */
async function commandKey(): Promise<PublicKey | null> {
  const text = opsCommandKey();
  if (!text) return null;
  const key = await openPublicKey(text);
  if (!key && toldUnopened !== text) {
    toldUnopened = text;
    const line = '[ops.hosting] OPS_COMMAND_KEY holds no Ed25519 public key the door can take; it stays closed';
    reportServerTrouble('ops.hosting', line, 'error');
  }
  return key;
}

/** Rust Ops' command answered, for `POST /api/ops/hosting`. */
export async function answerHostingCommand(request: Request, nowMs: number = Date.now()): Promise<Response> {
  const key = await commandKey();
  if (!key) return shut();
  const knock = await readKnock(request, BOUNDS);
  if (!knock.ok) return knock.answer;
  const signed = await checkSigned(HOSTING_WIRE, key, request.headers, knock.body, nowMs);
  if (!signed.ok) return failed(401, signed.why);
  const command = parseCommand(knock.body);
  if (!command) {
    console.warn('[ops.hosting] a signed body is not a version 1 command');
    return failed(400, 'command');
  }
  if (command.command === 'lookup') return answerLookup(command.allocation);
  return command.command === 'outcome' ? answerOutcome(command) : answerOrder(command);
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
  if (!record.ok) return askFailed('lookup', allocation, 503, record.why);
  const provider = providerFor(record.value);
  if (!provider.ok) return askFailed('lookup', allocation, 503, provider.why);
  const found = await provider.value.findServer(nameOf(allocation));
  if (!found.ok) return askFailed('lookup', allocation, 502, refusalOf(found.error), detailOf(found.error));
  const held = found.value;
  if (held.kind === 'one') {
    const { providerId, status, endsOn } = held.server;
    note(`[ops.hosting] ${allocation}:lookup server ${providerId} ${status}${endsOn ? ` ends ${endsOn}` : ''}`);
    await keepAddress(org.value, allocation, record.value, held.server);
    return answered(LOOKUP_ANSWERS.server(providerId, status, endsOn));
  }
  note(`[ops.hosting] ${allocation}:lookup ${held.kind}`);
  return answered(held.kind === 'several' ? LOOKUP_ANSWERS.several : LOOKUP_ANSWERS.nothing);
}

/** An ask that could not be finished: an error, so nothing is read from it. */
function askFailed(ask: 'lookup' | 'outcome', allocation: string, status: number, why: Refusal, detail?: string): Response {
  const line = `[ops.hosting] ${allocation}:${ask} failed ${why}${detail ? `: ${detail}` : ''}`;
  reportServerTrouble('ops.hosting', line, 'error', { command: ask, answer: 'failed', why });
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

/* ── what became of a reinstall ──────────────────────────────────────────── */

/**
 * What became of a reinstall whose answer was lost. No receipt means it never reached the provider, and never will: one
 * is given only to a reservation, and this intent is past that. Otherwise the provider's own record of the server says,
 * by the reinstall's name: held there, it was taken; not there, it is still unknown, since the record may be behind.
 */
async function answerOutcome(command: OutcomeCommand): Promise<Response> {
  const { allocation, generation, attempt } = command;
  const said = (answer: string): void => note(`[ops.hosting] ${allocation}:${generation}:outcome#${attempt} ${answer}`);
  const org = await organisationOf(allocation);
  if (!org.ok) return failed(503, org.why);
  const sending = org.value === null ? null : await sendingOf(org.value, command);
  if (sending && !sending.ok) return askFailed('outcome', allocation, 503, sending.why);
  if (org.value === null || !sending?.value) {
    console.warn(`[ops.hosting] ${allocation}:${generation}:outcome#${attempt} names no reinstall`);
    return failed(400, 'intent');
  }
  if (sending.value === 'reserved') {
    said('unknown reserved');
    return answered(ORDER_ANSWERS.unknown);
  }
  if (sending.value === 'never-sent') {
    said('refused never-sent');
    return answered(ORDER_ANSWERS.refused('never-sent'));
  }
  const provider = await providerOf(org.value, allocation);
  if (!provider.ok) return askFailed('outcome', allocation, 503, provider.why);
  const ordered = await orderedServer(org.value, allocation);
  if (!ordered.ok) return askFailed('outcome', allocation, 503, ordered.why);
  const taken = await provider.value.tookReinstall(ordered.value, await reinstallName(allocation, generation, attempt));
  if (!taken.ok) return askFailed('outcome', allocation, 502, refusalOf(taken.error), detailOf(taken.error));
  said(taken.value ? `accepted ${ordered.value}` : 'unknown not in the provider’s record');
  return answered(taken.value ? ORDER_ANSWERS.accepted(ordered.value) : ORDER_ANSWERS.unknown);
}

/**
 * How far the reinstall of a command got, in `org`: still reserved, sent on its receipt, or never sent; null when the
 * journal holds none. The intent is read before its receipt: one read past its reservation can be given none after.
 */
async function sendingOf(org: string, { allocation, generation, attempt }: OutcomeCommand): Promise<Held<'reserved' | 'sent' | 'never-sent' | null>> {
  const admin = createSupabaseAdminClient();
  const intent = await admin
    .from('ops_intents')
    .select('id, outcome')
    .eq('org_id', org)
    .eq('server_id', allocation)
    .eq('generation', generation)
    .eq('kind', 'reinstall')
    .eq('attempt', attempt)
    .maybeSingle();
  if (intent.error) return unread('ops_intents', intent.error);
  if (!intent.data) return { ok: true, value: null };
  if (intent.data.outcome === 'reserved') return { ok: true, value: 'reserved' };
  const receipt = await admin.from('ops_dispatches').select('intent_id').eq('org_id', org).eq('intent_id', intent.data.id).maybeSingle();
  if (receipt.error) return unread('ops_dispatches', receipt.error);
  return { ok: true, value: receipt.data ? 'sent' : 'never-sent' };
}

/* ── an order ────────────────────────────────────────────────────────────── */

/** A create, a cancel or a reinstall: its receipt first, then its record in the receipt's organisation, then the provider. */
async function answerOrder(command: OrderCommand): Promise<Response> {
  const outcome = command.command === 'reinstall' && !isReinstallOn() ? refused('reinstall-off') : await order(command);
  tell(command, outcome);
  if (outcome.answer === 'accepted') return answered(ORDER_ANSWERS.accepted(outcome.reference));
  return answered(outcome.answer === 'refused' ? ORDER_ANSWERS.refused(outcome.why) : ORDER_ANSWERS.unknown);
}

async function order(command: OrderCommand): Promise<Outcome> {
  const receipt = await receiptOf(command);
  return receipt.verdict === 'dispatch' ? carry(command, receipt.org) : passedOver(receipt);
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
  switch (command.command) {
    case 'create':
      return create(provider.value, org, record.value, command);
    case 'cancel':
      return cancel(provider.value, org, command.allocation);
    case 'reinstall':
      return reinstall(provider.value, org, command);
  }
}

/**
 * A create looks first: a server already named for the allocation is the order, with the host it was prepared for, and
 * two are a person's to settle. A record with an address and no server of its name at the provider stands for a server
 * that came some other way, and a second one is never bought beside it. Only a server about to be ordered has its host
 * prepared, and nothing is ordered without.
 */
async function create(provider: HostingProvider, org: string, record: ServerRecord, { allocation, generation }: OrderCommand): Promise<Outcome> {
  if (!record.plan || !record.region) return refused('incomplete');
  const name = nameOf(allocation);
  const found = await provider.findServer(name);
  if (!found.ok) return refused(refusalOf(found.error), detailOf(found.error));
  if (found.value.kind === 'one') {
    await keepAddress(org, allocation, record, found.value.server);
    return accepted(found.value.server.providerId);
  }
  if (found.value.kind === 'several') return unknown('several');
  if (record.hostname) return refused('has-address');
  const host = await prepareHost(allocation, generation);
  if (!host.ok) return refused(host.why, host.detail);
  const made = await provider.createServer({ productId: record.plan, region: record.region, name, ...host.data });
  if (!made.ok) return wrote(made.error);
  await keepAddress(org, allocation, record, made.value);
  return accepted(made.value.providerId);
}

/** A cancel ends the server the journal's accepted create named, in the receipt's organisation. */
async function cancel(provider: HostingProvider, org: string, allocation: string): Promise<Outcome> {
  const ordered = await orderedServer(org, allocation);
  if (!ordered.ok) return refused(ordered.why);
  const ended = await provider.cancelServer(ordered.value);
  return ended.ok ? accepted(ordered.value) : wrote(ended.error);
}

/**
 * A reinstall wipes the server the journal's accepted create named, and only while the provider holds that one, and it
 * alone, under the allocation's name: the act cannot be taken back, so two records name its server, never one. It
 * carries the way in of the server's next agent, and without one it is not sent, since nobody could enter what is left.
 */
async function reinstall(provider: HostingProvider, org: string, { allocation, generation, attempt }: OrderCommand): Promise<Outcome> {
  const ordered = await orderedServer(org, allocation);
  if (!ordered.ok) return refused(ordered.why);
  const found = await provider.findServer(nameOf(allocation));
  if (!found.ok) return refused(refusalOf(found.error), detailOf(found.error));
  if (found.value.kind !== 'one' || found.value.server.providerId !== ordered.value) return refused('mismatch');
  const host = await prepareHost(allocation, generation);
  if (!host.ok) return refused(host.why, host.detail);
  if (!host.data.cloudInit) return refused('agent-unset');
  const sent = await provider.reinstallServer(ordered.value, { requestId: await reinstallName(allocation, generation, attempt), cloudInit: host.data.cloudInit });
  return sent.ok ? accepted(ordered.value) : wrote(sent.error);
}

/** A write the provider did not finish: unknown when it may have acted (the port's own word), refused otherwise. */
const wrote = (error: HostingError): Outcome => (error.kind === 'unknown' ? unknown('provider', detailOf(error)) : refused(refusalOf(error), detailOf(error)));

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
  reportServerTrouble('ops.hosting', line, 'error', { command: command.command, answer: outcome.answer, why: outcome.why });
}

/* ── the record and its provider ─────────────────────────────────────────── */

/** The record of `allocation` in `org`: its provider, product and region. */
async function recordOf(org: string, allocation: string): Promise<Held<ServerRecord>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('managed_servers').select('provider, region, plan, hostname').eq('org_id', org).eq('id', allocation).maybeSingle();
  if (error) return unread('managed_servers', error);
  return data ? { ok: true, value: data } : { ok: false, why: 'no-server' };
}

/**
 * Keeps the provider's address of a server on its record, which is where the customer's Servers page reads it: the
 * journal holds none, and the rest of the row is drawn from the journal (`0057`). Written only when it is an address and
 * differs; a provider that says none yet leaves what is there. A write that fails is logged and fails nothing, since
 * the command's answer stands either way and the next lookup writes it.
 */
async function keepAddress(org: string, allocation: string, record: ServerRecord, server: ProviderServer): Promise<void> {
  const address = z.ipv4().safeParse(server.ipv4);
  if (!address.success || address.data === record.hostname) return;
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('managed_servers').update({ hostname: address.data }).eq('org_id', org).eq('id', allocation);
  if (error) console.warn(`[ops.hosting] ${allocation}: the server's address was not kept:`, error.code ?? '', error.message);
}

/** The adapter of the provider `allocation` stands at, by its record in `org`. */
async function providerOf(org: string, allocation: string): Promise<Held<HostingProvider>> {
  const record = await recordOf(org, allocation);
  return record.ok ? providerFor(record.value) : record;
}

/** The adapter of a record's provider, on the credentials the Worker holds. */
function providerFor(record: ServerRecord): Held<HostingProvider> {
  if (record.provider !== 'contabo') return { ok: false, why: 'provider-unknown' };
  const settings = contaboSettings();
  return settings.ok ? { ok: true, value: contaboHosting(settings.credentials) } : { ok: false, why: 'provider-unset' };
}

function unread(table: string, error: { readonly code?: string; readonly message: string }): { readonly ok: false; readonly why: 'unread' } {
  console.warn(`[ops.hosting] ${table} could not be read:`, error.code ?? '', error.message);
  return { ok: false, why: 'unread' };
}
