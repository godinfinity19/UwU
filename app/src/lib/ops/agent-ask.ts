import { z } from 'zod';

import { parseBody } from './json-body';
import type { SignedWire } from './signature';

/**
 * ── What an agent asks the product, the wire (ADR-206) ──────────────────────
 *
 * The agent on a server we run asks one of two things: to be let in, with the token its server was prepared with, or
 * where it stands. Every ask names the agent's public key and is signed by it, so what the door knows of a host is that
 * it holds the key, and no secret of the host's is ever sent. Both sides read a version 1 envelope strictly, from the
 * same fixtures (`runtime/agent/tests/contract/enrollment/`). Framework-free.
 */

export const AGENT_WIRE: SignedWire = {
  context: 'uwu-agent/v1',
  timestampHeader: 'x-uwu-agent-timestamp',
  signatureHeader: 'x-uwu-agent-signature',
};
/** The largest ask the door reads: one to be let in is 197 bytes. */
export const ASK_MAX_BYTES = 512;

/** The agent's public key: Ed25519's 32 bytes in base64url without padding. */
const key = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const askSchema = z.discriminatedUnion('ask', [
  z.strictObject({
    v: z.literal(1),
    ask: z.literal('enroll'),
    /** a managed server's id as Postgres writes it */
    server: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    token: z.string().regex(/^[0-9a-f]{64}$/),
    key,
  }),
  z.strictObject({ v: z.literal(1), ask: z.literal('standing'), key }),
]);

export type AgentAsk = z.infer<typeof askSchema>;
export type EnrollAsk = Extract<AgentAsk, { ask: 'enroll' }>;

/** The ask a body holds, or null when it is not exactly a version 1 ask. */
export const parseAsk = (body: Uint8Array): AgentAsk | null => parseBody(askSchema, body);

/**
 * What the door answers: this key is in, under its server's generation now; not yet, and the token is still good; or
 * no, for good. Why is never said, since whoever asks may not be the host.
 */
export type AgentAnswer =
  | { readonly v: 1; readonly answer: 'held'; readonly generation: number }
  | { readonly v: 1; readonly answer: 'later' }
  | { readonly v: 1; readonly answer: 'refused' };

export const AGENT_ANSWERS = {
  held: (generation: number): AgentAnswer => ({ v: 1, answer: 'held', generation }),
  later: { v: 1, answer: 'later' },
  refused: { v: 1, answer: 'refused' },
} as const satisfies Record<string, AgentAnswer | ((generation: number) => AgentAnswer)>;
