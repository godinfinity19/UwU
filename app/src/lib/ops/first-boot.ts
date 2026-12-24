import 'server-only';

import { z } from 'zod';

import { agentProgram, isAgentDoorOpen, opsReleaseKey } from '@/lib/env';
import type { NewServer } from '@/lib/hosting/port';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { dashboardUrl } from '@/lib/urls';

import type { Refusal } from './command';
import { openPublicKey } from './signature';

/**
 * ── What a new server is told at its first boot (ADR-206, ADR-208) ─────────
 *
 * It is told where to ask and with what: a file only Root reads, holding the server's id, a token that lets one host in
 * once, and the product's own address. And it is told to bring what the agent's units need, from Ubuntu's own archive,
 * then the agent: one program from the product's address, run only if its bytes have the digest written here, inside
 * the order itself, so nothing that came to stand at that address since is run. The agent reads the file and asks at
 * the door (`agent-door.ts`), as `runtime/agent/tests/contract/first-boot/` holds both sides to it.
 *
 * Whose releases the host applies is in that file too, as the signer's public key. It is said here and never by the
 * door: an answer that carried a release and the key it is checked with would prove nothing.
 */

/** Where the agent finds what its server was prepared with. */
const ENROLLMENT_FILE = '/etc/uwu-agent/enrollment.json';
/** Cloudflare's ceiling for one static file, 25 MiB (its Workers limits page, read 2026-12-22); the program is 1.7 MB. */
const PROGRAM_BYTES_MAX = 25 * 1024 * 1024;
/** The most `ops_agent_open` gives: a server may take hours to come up, and no other token is opened while it does. */
const TOKEN_MINUTES = 24 * 60;

/** Where the program is brought before it is known to be ours, in memory; only Root writes there. */
const BROUGHT = '/run/uwu-agent.new';
/** The path the agent's units name. */
const PROGRAM = '/usr/local/bin/uwu-agent';

/**
 * What a host is brought from Ubuntu's own archive, whether or not the provider's image holds it: Docker with Compose,
 * which run its components, and AppArmor, which Docker confines them with and only recommends; polkit, which reads the
 * agent's one rule; curl and the roots it and the agent know the product's address by.
 */
const PACKAGES = 'apparmor ca-certificates curl docker-compose-v2 docker.io polkitd';
/** Seconds before each try, as curl waits by itself between the tries of `--retry 12`. */
const PAUSES = '0 1 2 4 8 16 32 64 128 256 512 600 600';

type Preparation = {
  readonly server: string;
  readonly token: string;
  readonly door: string;
  readonly program: string;
  /** the release signer's public key in hex, or null while there is none: the host then applies no release */
  readonly signer: string | null;
};

/** The provider's first-boot data for a host: a cloud-config in JSON, which YAML reads as it stands. */
export function firstBootDocument({ server, token, door, program, signer }: Preparation): string {
  const content = JSON.stringify({ v: 1, server, token, door, ...(signer ? { signer } : {}) });
  const file = { path: ENROLLMENT_FILE, owner: 'root:root', permissions: '0600', content };
  return `#cloud-config\n${JSON.stringify({ write_files: [file], runcmd: [startProgram(door, program)] })}\n`;
}

/**
 * Brings `PACKAGES`, nobody asked anything: a file the host has its own way stays its own. The wait for another holder
 * of dpkg's lock is apt's; an archive that is down, a lock apt does not wait for and a Docker that does not start,
 * which its package says nothing of, are tried again. The loop ends as its last try did.
 */
function bringPackages(): string {
  const answers = '--yes --option Dpkg::Options::=--force-confold --option DPkg::Lock::Timeout=300';
  const tried = [
    'apt-get --quiet update',
    `DEBIAN_FRONTEND=noninteractive apt-get --quiet ${answers} --no-install-recommends install ${PACKAGES}`,
    'systemctl enable --now docker.service',
    'break',
  ].join(' && ');
  return `for pause in ${PAUSES}; do sleep $pause; ${tried}; done`;
}

/**
 * The one command of the first boot, for `sh`: each step runs only if the one before it did, so a host Docker did not
 * come to is left with no agent. The download is asked for up to twelve times more, curl doubling its wait from a
 * second to ten minutes, for an hour at the most: a first boot comes once, and the network or the product may be down
 * at that moment. `runtime/agent/tests/first-boot.sh` runs it.
 */
function startProgram(door: string, program: string): string {
  const once = `--fail --silent --show-error --proto '=https' --max-filesize ${PROGRAM_BYTES_MAX} --max-time 300`;
  const again = '--retry 12 --retry-all-errors --retry-max-time 3600';
  return [
    bringPackages(),
    `curl ${once} ${again} --output ${BROUGHT} '${door}/agent/uwu-agent-${program}'`,
    `echo '${program}  ${BROUGHT}' | sha256sum --check --strict --status`,
    `install -m 0755 ${BROUGHT} ${PROGRAM}`,
    // the units, the user they run as and the one rule that user is under, all held in the program (`src/host_files.rs`)
    `${PROGRAM} setup`,
    'systemd-sysusers /etc/sysusers.d/uwu-agent.conf',
    'systemctl daemon-reload',
    'systemctl enable uwu-agent.service',
    // the product lets a host in by its key once, so all it runs the agent by outlives a power cut from here on
    'sync',
    'systemctl start uwu-agent.service',
  ].join(' && ');
}

/** Held to a plain name, since it stands in a command of the host's shell. */
const httpsAddress = z.url({ protocol: /^https$/, hostname: z.regexes.domain });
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
  const program = agentProgram();
  const release = opsReleaseKey();
  const signer = release ? await openPublicKey(release) : null;
  if (!door || !program || (release && !signer)) return { ok: false, why: 'agent-unset' };
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_agent_open', { p_server: server, p_generation: generation, p_minutes: TOKEN_MINUTES });
  if (error) return { ok: false, why: 'unread', detail: `${error.code ?? ''} ${error.message}`.trim() };
  const read = openedSchema.safeParse(data);
  if (!read.success) return { ok: false, why: 'unread', detail: 'ops_agent_open answered what the door cannot read' };
  const [said] = read.data;
  if (said.verdict !== 'opened') return { ok: false, why: said.verdict };
  return { ok: true, data: { cloudInit: firstBootDocument({ server, token: said.token, door, program, signer: signer?.hex ?? null }) } };
}

/** This deployment's dashboard origin, or null when it is not an https address a host may be sent to. */
function ownAddress(): string | null {
  const address = httpsAddress.safeParse(dashboardUrl());
  return address.success ? new URL(address.data).origin : null;
}

/** A provider may repeat what it was sent in the reason it gives, whole or cut short; a token never reaches a log. */
export const hideTokens = (text: string): string => text.replace(/[0-9a-f]{16,}/g, '[hidden]');
