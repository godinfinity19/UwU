import 'server-only';

import { z } from 'zod';

import { isAgentDoorOpen } from '@/lib/env';
import { ENGINE_LIMITER } from '@/lib/guardrails/edge-limiter';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';

import { AGENT_ANSWERS, AGENT_WIRE, ASK_MAX_BYTES, parseAsk, type AgentAsk, type EnrollAsk, type ReportAsk } from './agent-ask';
import { answered, failed, note, readKnock, shut, type DoorBounds } from './door';
import { momentOf } from './release-moment';
import { checkSigned, openPublicKey } from './signature';

/**
 * ── The door a managed server's agent asks at (ADR-206) ─────────────────────
 *
 * A host is let in by the token its server was ordered with (`runtime/provider`) and known afterwards by the key it
 * made itself. An ask is signed by the very key it names, within the minute, before the database is asked anything; the
 * database alone decides, and the agent hears one of four words. A database that cannot be read is a 503, since a host
 * refused stops asking. A release passes through as it was kept, once its customer's work leaves room for it
 * (`release-moment.ts`): the door holds no key to sign one with, and the host checks it against the key it was prepared
 * with (`0053_ops_releases.sql`).
 */

const BOUNDS: DoorBounds = {
  name: 'ops-agent',
  maxBytes: ASK_MAX_BYTES,
  // One agent asks every few minutes from an address of its own, and fifteen times in its busiest minute at most
  // (`limits.json`, held on both sides); the shared counter behind it takes the same thirty.
  perAddress: { limit: 30, windowMs: 60_000 },
  limiter: ENGINE_LIMITER,
};

/** The refusals only a token already used, or a key already known, can meet: somebody else holds a copy of one. */
const SOMEBODY_ELSE: ReadonlySet<Refused> = new Set(['spent', 'reused']);

const generation = z.number().int().min(1);
const REFUSED = ['unknown', 'spent', 'ended', 'expired', 'reused'] as const;
type Refused = (typeof REFUSED)[number];
const enrolledSchema = z.tuple([
  z.discriminatedUnion('verdict', [
    z.object({ verdict: z.literal('enrolled'), generation }),
    z.object({ verdict: z.literal('later') }),
    z.object({ verdict: z.enum(REFUSED) }),
  ]),
]);
const standingSchema = z.array(z.object({ server_id: z.string(), generation })).max(1);
/** Where a kept manifest names its server and says its number, which its row holds to be its own (`ops_releases_says_its_row`, 0053). */
const NAMED = /^(?:.*\n){2}target ([0-9a-f-]{36})\n.*\nsequence ([1-9]\d{0,14})\n/;
const newestSchema = z
  .array(
    z.union([
      z
        .object({ generation, manifest: z.string().regex(NAMED), signature: z.string(), artifact: z.string() })
        .transform((kept) => {
          const [, server = '', release] = NAMED.exec(kept.manifest) ?? [];
          return { ...kept, server, release: Number(release) };
        }),
      z.object({ generation, manifest: z.null(), signature: z.null(), artifact: z.null() }),
    ]),
  )
  .max(1);
const heardSchema = z.tuple([
  z.discriminatedUnion('verdict', [
    z.object({ verdict: z.enum(['written', 'settled', 'unknown']), generation }),
    z.object({ verdict: z.literal('refused') }),
  ]),
]);

/** An agent's ask answered, for `POST /api/ops/agent`. */
export async function answerAgentAsk(request: Request, nowMs: number = Date.now()): Promise<Response> {
  if (!isAgentDoorOpen()) return shut();
  const knock = await readKnock(request, BOUNDS);
  if (!knock.ok) return knock.answer;
  const ask = parseAsk(knock.body);
  if (!ask) return failed(400, 'ask');
  const key = await openPublicKey(ask.key);
  if (!key) return failed(400, 'key');
  const signed = await checkSigned(AGENT_WIRE, key, request.headers, knock.body, nowMs);
  if (!signed.ok) return failed(401, signed.why);
  switch (ask.ask) {
    case 'enroll':
      return letIn(ask, key.hex);
    case 'standing':
      return whereItStands(key.hex);
    case 'newest':
      return itsNewest(key.hex, nowMs);
    case 'report':
      return howItEnded(ask, key.hex);
  }
}

/** A host that brings its token. Asked twice, as after an answer the network lost, it is let in once and told so again. */
async function letIn({ server, token }: EnrollAsk, key: string): Promise<Response> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .rpc('ops_agent_enroll', { p_server: server, p_token: token, p_key: key })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const read = enrolledSchema.safeParse(error ? null : data);
  if (!read.success) return unread('enroll', error);
  const [said] = read.data;
  if (said.verdict === 'enrolled') {
    note(`[ops.agent] ${server} let its host in under generation ${said.generation}`);
    return answered(AGENT_ANSWERS.held(said.generation));
  }
  if (said.verdict === 'later') {
    note(`[ops.agent] ${server} has a host waiting: the server is not the company's alone yet`);
    return answered(AGENT_ANSWERS.later);
  }
  tellRefused(server, said.verdict);
  return answered(AGENT_ANSWERS.refused);
}

function tellRefused(server: string, why: Refused): void {
  const line = `[ops.agent] a host for ${server} refused: ${why}`;
  if (SOMEBODY_ELSE.has(why)) reportServerTrouble('ops.agent', line, 'error', { ask: 'enroll', why });
  else console.warn(line);
}

/** A host that asks whether its key is still in, and under which generation of its server. */
async function whereItStands(key: string): Promise<Response> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_agent_standing', { p_key: key }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const read = standingSchema.safeParse(error ? null : data);
  if (!read.success) return unread('standing', error);
  const [held] = read.data;
  return held ? answered(AGENT_ANSWERS.held(held.generation)) : notIn('standing');
}

/**
 * A host that asks for the newest release of its server's generation: it is given it at a moment when it may be begun, told
 * to ask again while the customer's work holds it, and told only where it stands when none waits for it.
 */
async function itsNewest(key: string, nowMs: number): Promise<Response> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_release_newest', { p_key: key }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const read = newestSchema.safeParse(error ? null : data);
  if (!read.success) return unread('newest', error);
  const [found] = read.data;
  if (!found) return notIn('newest');
  if (found.manifest === null) return answered(AGENT_ANSWERS.held(found.generation));
  switch (await momentOf(found, nowMs)) {
    case 'now':
      return answered(AGENT_ANSWERS.release(found.generation, found));
    case 'later':
      note(`[ops.agent] release ${found.release} of ${found.server} waits: work of its customer's is under way`);
      return answered(AGENT_ANSWERS.later);
    case 'ended':
      return answered(AGENT_ANSWERS.held(found.generation));
    case null:
      return failed(503, 'unread');
  }
}

/**
 * A host that says how a release ended, or why it would not apply it. Said again, as after an answer the network lost or
 * at a start of its agent, it is kept once.
 */
async function howItEnded(ask: ReportAsk, key: string): Promise<Response> {
  const admin = createSupabaseAdminClient();
  const release = { p_key: key, p_sequence: ask.release };
  const kept =
    ask.ended === 'refused'
      ? admin.rpc('ops_release_refuse', { ...release, p_refusal: ask.why })
      : admin.rpc('ops_release_report', { ...release, p_ended: ask.ended });
  const { data, error } = await kept.setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const read = heardSchema.safeParse(error ? null : data);
  if (!read.success) return unread('report', error);
  const [said] = read.data;
  if (said.verdict === 'refused') return notIn('report');
  const why = ask.ended === 'refused' ? ask.why : ask.ended;
  const how = ask.ended === 'refused' ? `refused, ${why}` : why;
  const line = `[ops.agent] release ${ask.release} ended ${how}: ${said.verdict}`;
  if (said.verdict === 'written' && why !== 'healthy') reportServerTrouble('ops.agent', line, 'error', { ask: 'report', why });
  else note(line);
  return answered(AGENT_ANSWERS.held(said.generation));
}

/** A key that was never let in, or no longer is. Which of the two is not said. */
function notIn(ask: AgentAsk['ask']): Response {
  note(`[ops.agent] ${ask}: asked with a key that is not in`);
  return answered(AGENT_ANSWERS.refused);
}

/** A database that said no was told at its own door (`supabaseFetch`); an answer in a shape this build does not know is told here. */
function unread(ask: AgentAsk['ask'], error: { readonly code?: string; readonly message: string } | null): Response {
  if (error) console.warn(`[ops.agent] ${ask}: the database was not read:`, `${error.code ?? ''} ${error.message}`.trim());
  else reportServerTrouble('ops.agent', `[ops.agent] ${ask}: the database answered what the door cannot read`, 'error', { ask, why: 'unread' });
  return failed(503, 'unread');
}
