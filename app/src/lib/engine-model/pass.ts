import 'server-only';

import { z } from 'zod';

import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { editorReady } from '@/lib/editor/router';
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
/** Far longer than a sealed pass, which is about 230 characters. */
const SEALED_MAX = 2000;

const passShape = z.object({ v: z.literal(1), org: z.guid(), connection: z.guid(), id: z.guid(), exp: z.number().int() });
export type ModelPass = z.infer<typeof passShape>;

/** What a run is handed to reach the model: the gateway's address and its pass. */
export type ModelHandoff = { readonly url: string; readonly pass: string };

/** A pass for one run of an organisation's engine connection, taken for three hours from `nowMs`. */
export function sealPass(org: string, connection: string, nowMs: number = Date.now()): string {
  return encryptSecret(JSON.stringify({ v: 1, org, connection, id: crypto.randomUUID(), exp: nowMs + PASS_LIFETIME_MS }));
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
 * What a run of this connection is handed: the gateway on the dashboard's own address and a fresh pass. None while
 * the editor's seat is empty or this deployment has no address an engine can reach, and the run then makes its
 * clips without hook lines, as it always did.
 */
export function modelHandoff(org: string, connection: string, nowMs: number = Date.now()): ModelHandoff | undefined {
  const origin = dashboardUrl();
  if (!origin || !editorReady()) return undefined;
  return { url: new URL(GATEWAY_PATH, origin).toString(), pass: sealPass(org, connection, nowMs) };
}
