import 'server-only';

import { z } from 'zod';

import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { dashboardUrl } from '@/lib/urls';

/**
 * ── The pass a run carries to the model's gateway (ADR-166) ─────────────────
 *
 * A clips run started from the dashboard is handed the gateway's address and a pass: whose run it is (the
 * organisation and its engine connection), a number of its own, and when it stops being taken, sealed with the
 * platform's encryption key, so no engine can read or forge one. The model's key never leaves the Worker (ADR-150):
 * an engine holds a pass, and the gateway asks the model on the run's behalf. The engine keeps the request that
 * started a run in its database, in clear, so a pass is worth nothing three hours later, long past any run's hooks.
 */

export const PASS_LIFETIME_MS = 3 * 60 * 60 * 1000;
export const GATEWAY_PATH = '/api/engine-model';
/** Far longer than a sealed pass, which is about 230 characters, or 500 with a file. */
const SEALED_MAX = 2000;

const whole = z.number().int().nonnegative();
/** The file Google hands over for a run (`file.ts`): the export, which of its archives, and where in it the one entry lies. */
const handedFile = z.object({ export: z.guid(), at: whole, offset: whole, packed: whole, size: whole, method: z.enum(['stored', 'deflated']), crc: whole });
export type HandedFile = z.infer<typeof handedFile>;

const passShape = z.object({ v: z.literal(1), org: z.guid(), connection: z.guid(), id: z.guid(), exp: z.number().int(), file: handedFile.optional() });
export type ModelPass = z.infer<typeof passShape>;

/** What a run is handed to reach the model: the gateway's address and its pass. */
export type ModelHandoff = { readonly url: string; readonly pass: string };

/** A pass for one run of an organisation's engine connection, taken for three hours from `nowMs`; with the file Google hands over for it, if one does. */
export function sealPass(org: string, connection: string, nowMs: number = Date.now(), file?: HandedFile): string {
  return encryptSecret(JSON.stringify({ v: 1, org, connection, id: crypto.randomUUID(), exp: nowMs + PASS_LIFETIME_MS, file }));
}

/** The pass a request carried, or null for one that is not ours, is damaged, has run out or says it lasts longer than any pass does. */
export function openPass(sealed: unknown, nowMs: number = Date.now()): ModelPass | null {
  if (typeof sealed !== 'string' || sealed === '' || sealed.length > SEALED_MAX) return null;
  let opened: unknown;
  try {
    opened = JSON.parse(decryptSecret(sealed));
  } catch {
    return null;
  }
  const pass = passShape.safeParse(opened);
  if (!pass.success) return null;
  return pass.data.exp > nowMs && pass.data.exp <= nowMs + PASS_LIFETIME_MS ? pass.data : null;
}

/**
 * The gateway on the dashboard's own address and a fresh pass, for a run that must hear a file. Hearing uses no
 * writer key (`words.ts`), so it needs a pass even while no writer is set. None where this deployment has no address
 * an engine can reach.
 */
export function hearingHandoff(org: string, connection: string, nowMs: number = Date.now(), file?: HandedFile): ModelHandoff | undefined {
  const origin = dashboardUrl();
  if (!origin) return undefined;
  return { url: new URL(GATEWAY_PATH, origin).toString(), pass: sealPass(org, connection, nowMs, file) };
}
