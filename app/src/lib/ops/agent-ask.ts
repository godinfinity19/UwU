import { z } from 'zod';

import { parseBody } from './json-body';
import type { SignedWire } from './signature';

/**
 * ── What an agent asks the product, the wire (ADR-206) ──────────────────────
 *
 * The agent on a server we run asks to be let in, with the token its server was prepared with; where it stands; or for
 * the newest release there is for it. And it tells how a release ended, or why it would not apply it. Every ask names the agent's public key and is
 * signed by it, so what the door knows of a host is that it holds the key, and no secret of the host's is ever sent.
 * Both sides read a version 1 envelope strictly, from the same fixtures (`runtime/agent/tests/contract/enrollment/`).
 * Framework-free.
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

/** Why a host would not apply a release, in the agent's words (`Reason`, `runtime/agent/src/ask.rs`); the journal keeps no other. */
export const REFUSALS = [
  'unsigned',
  'malformed',
  'other_server',
  'other_generation',
  'incompatible',
  'other_artifact',
  'superseded',
  'expired',
  'valid_too_long',
  'no_way_back',
  'unexplained_journal',
  'no_images',
] as const;

const report = {
  v: z.literal(1),
  ask: z.literal('report'),
  /** its number among its server's releases */
  release: z.number().int().min(1),
  key,
};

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
  z.strictObject({ v: z.literal(1), ask: z.literal('newest'), key }),
  z.discriminatedUnion('ended', [
    z.strictObject({ ...report, ended: z.enum(['healthy', 'rolled_back', 'stuck']) }),
    z.strictObject({ ...report, ended: z.literal('refused'), why: z.enum(REFUSALS) }),
  ]),
]);

export type AgentAsk = z.infer<typeof askSchema>;
export type EnrollAsk = Extract<AgentAsk, { ask: 'enroll' }>;
export type ReportAsk = Extract<AgentAsk, { ask: 'report' }>;

/** The ask a body holds, or null when it is not exactly a version 1 ask. */
export const parseAsk = (body: Uint8Array): AgentAsk | null => parseBody(askSchema, body);

/**
 * What the door answers: this key is in, under its server's generation now; not yet, and the token is still good; or
 * no, for good. Why is never said, since whoever asks may not be the host. A key that is in may be offered a release
 * with it: its number, the bytes its signer signed, that signature in hex, and the artifact those bytes name by its
 * digest. The agent believes the signature and not the door; the number is what it answers by when it believes nothing.
 */
export type AgentAnswer =
  | { readonly v: 1; readonly answer: 'held'; readonly generation: number }
  | ({ readonly v: 1; readonly answer: 'release'; readonly generation: number } & OfferedRelease)
  | { readonly v: 1; readonly answer: 'later' }
  | { readonly v: 1; readonly answer: 'refused' };

export type OfferedRelease = {
  readonly release: number;
  readonly manifest: string;
  readonly signature: string;
  readonly artifact: string;
};

export const AGENT_ANSWERS = {
  held: (generation: number): AgentAnswer => ({ v: 1, answer: 'held', generation }),
  later: { v: 1, answer: 'later' },
  refused: { v: 1, answer: 'refused' },
  release: (generation: number, { release, manifest, signature, artifact }: OfferedRelease): AgentAnswer => ({
    v: 1,
    answer: 'release',
    generation,
    release,
    manifest,
    signature,
    artifact,
  }),
} as const;
