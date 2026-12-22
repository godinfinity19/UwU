import 'server-only';

import { z } from 'zod';

import { isAgentDoorOpen } from '@/lib/env';
import { ENGINE_LIMITER } from '@/lib/guardrails/edge-limiter';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';

import { AGENT_ANSWERS, AGENT_WIRE, ASK_MAX_BYTES, parseAsk, type AgentAsk, type EnrollAsk } from './agent-ask';
import { answered, failed, note, readKnock, shut, type DoorBounds } from './door';
import { checkSigned, openPublicKey } from './signature';

/**
 * ── The door a managed server's agent asks at (ADR-206) ─────────────────────
 *
 * A host is let in by the token its server was ordered with (`first-boot.ts`) and known afterwards by the key it made
 * itself. An ask is signed by the very key it names, within the minute, before the database is asked anything; the
 * database alone decides, and the agent hears one of three words. A database that cannot be read is a 503, since a
 * host refused stops asking.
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
const REFUSED = ['unknown', 'spent', 'ended', 'expired', 'stale', 'reused'] as const;
type Refused = (typeof REFUSED)[number];
const enrolledSchema = z.tuple([
  z.discriminatedUnion('verdict', [
    z.object({ verdict: z.literal('enrolled'), generation }),
    z.object({ verdict: z.literal('later') }),
    z.object({ verdict: z.enum(REFUSED) }),
  ]),
]);
const standingSchema = z.array(z.object({ server_id: z.string(), generation })).max(1);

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
  return ask.ask === 'enroll' ? letIn(ask, key.hex) : whereItStands(key.hex);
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
  if (held) return answered(AGENT_ANSWERS.held(held.generation));
  note('[ops.agent] a key that is not in asked where it stands');
  return answered(AGENT_ANSWERS.refused);
}

/** A database that said no was told at its own door (`supabaseFetch`); an answer in a shape this build does not know is told here. */
function unread(ask: AgentAsk['ask'], error: { readonly code?: string; readonly message: string } | null): Response {
  if (error) console.warn(`[ops.agent] ${ask}: the database was not read:`, `${error.code ?? ''} ${error.message}`.trim());
  else reportServerTrouble('ops.agent', `[ops.agent] ${ask}: the database answered what the door cannot read`, 'error', { ask, why: 'unread' });
  return failed(503, 'unread');
}
