import 'server-only';

import { z } from 'zod';

import { isAgentDoorOpen } from '@/lib/env';
import type { NewServer } from '@/lib/hosting/port';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { dashboardUrl } from '@/lib/urls';

import type { Refusal } from './command';

/**
 * ── What a new server is told at its first boot (ADR-206) ───────────────────
 *
 * The one thing it is told is where to ask and with what: a file only Root reads, holding the server's id, a token
 * that lets one host in once, and the product's own address. The provider's first boot writes it; the agent reads it
 * and asks at the door (`agent-door.ts`), as `runtime/agent/tests/contract/first-boot/` holds both sides to it.
 */

/** Where the agent finds what its server was prepared with. */
const ENROLLMENT_FILE = '/etc/uwu-agent/enrollment.json';
/** The most `ops_agent_open` gives: a server may take hours to come up, and no other token is opened while it does. */
const TOKEN_MINUTES = 24 * 60;

type Preparation = { readonly server: string; readonly token: string; readonly door: string };

/** The provider's first-boot data for a host: a cloud-config in JSON, which YAML reads as it stands. */
export function firstBootDocument({ server, token, door }: Preparation): string {
  const file = { path: ENROLLMENT_FILE, owner: 'root:root', permissions: '0600', content: JSON.stringify({ v: 1, server, token, door }) };
  return `#cloud-config\n${JSON.stringify({ write_files: [file] })}\n`;
}

const httpsAddress = z.url({ protocol: /^https$/ });
const openedSchema = z.tuple([
  z.discriminatedUnion('verdict', [
    z.object({ verdict: z.literal('opened'), token: z.string().regex(/^[0-9a-f]{64}$/) }),
    z.object({ verdict: z.enum(['stale', 'held']) }),
  ]),
]);

type Prepared =
  | { readonly ok: true; readonly data: Pick<NewServer, 'cloudInit'> }
  | { readonly ok: false; readonly why: Refusal; readonly detail?: string };

/**
 * What the provider is given beside an order for `server`: nothing while no agent may ask, else the document that lets
 * its host in under `generation`. Called once the order is certain to be sent, since a new token ends the one an
 * earlier order sent, and asked once: a copy of the ask that came late would end the next one's.
 */
export async function prepareHost(server: string, generation: number): Promise<Prepared> {
  if (!isAgentDoorOpen()) return { ok: true, data: {} };
  const door = ownAddress();
  if (!door) return { ok: false, why: 'agent-unset' };
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_agent_open', { p_server: server, p_generation: generation, p_minutes: TOKEN_MINUTES });
  if (error) return { ok: false, why: 'unread', detail: `${error.code ?? ''} ${error.message}`.trim() };
  const read = openedSchema.safeParse(data);
  if (!read.success) return { ok: false, why: 'unread', detail: 'ops_agent_open answered what the door cannot read' };
  const [said] = read.data;
  if (said.verdict !== 'opened') return { ok: false, why: said.verdict };
  return { ok: true, data: { cloudInit: firstBootDocument({ server, token: said.token, door }) } };
}

/** This deployment's dashboard origin, or null when it is not an https address a host may be sent to. */
function ownAddress(): string | null {
  const address = httpsAddress.safeParse(dashboardUrl());
  return address.success ? new URL(address.data).origin : null;
}

/** A provider may repeat what it was sent in the reason it gives, whole or cut short; a token never reaches a log. */
export const hideTokens = (text: string): string => text.replace(/[0-9a-f]{16,}/g, '[hidden]');
