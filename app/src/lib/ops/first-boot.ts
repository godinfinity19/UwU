import 'server-only';

import { z } from 'zod';

import { agentProgram, isAgentDoorOpen, opsRegistryReader, opsReleaseKey } from '@/lib/env';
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
 * cloud-init writes its files once and runs a command once, whatever comes of them, and a provider may restart a new
 * server while they work. So the work is a unit's, which goes on with it at every boot until the host is ready.
 *
 * Whose releases the host applies is in that file too, as the signer's public key. It is said here and never by the
 * door: an answer that carried a release and the key it is checked with would prove nothing.
 *
 * The company's private images are read with a sign-in of its own, in a second file: Root's install hands it to Docker,
 * and the agent, which has no use for it, is never told of it.
 */

/** Where the agent finds what its server was prepared with. */
const ENROLLMENT_FILE = '/etc/uwu-agent/enrollment.json';
/** Where Root's install finds Docker's sign-in (`runtime/agent/deploy/uwu-install@.service`). */
const REGISTRY_FILE = '/etc/uwu-agent/registry.json';
/** Cloudflare's ceiling for one static file, 25 MiB (its Workers limits page, read 2026-12-22); the program is 2 MB. */
const PROGRAM_BYTES_MAX = 25 * 1024 * 1024;
/** The most `ops_agent_open` gives: a server may take hours to come up, and no other token is opened while it does. */
const TOKEN_MINUTES = 24 * 60;

/**
 * Read by containerd, which keeps Docker's images, from its first start on: a layer's files are on the disk before its
 * books say the layer is there. Left to itself it does not wait for them, and a power cut during a pull, or within about
 * half a minute of one, leaves an image that is there, is never brought again and does not run.
 */
const IMAGES_FILE = '/etc/containerd/config.toml';
const IMAGES_ON_DISK = "version = 3\n\n[plugins.'io.containerd.service.v1.diff-service']\n  sync_fs = true\n";

/** Where the program is brought before it is known to be ours, in memory; only Root writes there. */
const BROUGHT = '/run/uwu-agent.new';
/** The path the agent's units name. */
const PROGRAM = '/usr/local/bin/uwu-agent';

/** What prepares the host, from its beginning each time: every step of it may be taken again. */
const SCRIPT = '/usr/local/sbin/uwu-first-boot';
/** There once all the host runs its agent by is on its disk: the first boot is over, and no later one does it again. */
const READY = '/etc/uwu-agent/ready';

/**
 * Said to the host at every boot, before cloud-init writes a file: until the host is ready its disk is waited for.
 * cloud-init notes that it has written its files, and never writes them again, up to half a minute before their words
 * are on the disk: a power cut in that time leaves each of them there and empty. `SCRIPT` ends it, since the packages
 * would take several times as long.
 */
const WAITED_FOR = `[ -e ${READY} ] || mount -o remount,sync /`;

const UNITS = '/etc/systemd/system';
/**
 * The unit the host is prepared by. A try that fails is followed by another, a second later at first and ten minutes
 * later at the most, for as long as it takes: Ubuntu's archive or the product may be down, or dpkg's lock another's.
 * What it says is in the journal under its name, and on the console, which a provider shows where nobody can sign in.
 */
const UNIT = 'uwu-first-boot.service';
const UNTIL_READY = `[Unit]
Description=UwUMat9 first boot
ConditionPathExists=!${READY}
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
Type=exec
ExecStart=/bin/sh ${SCRIPT}
StandardOutput=journal+console
Restart=on-failure
RestartSec=1
RestartSteps=10
RestartMaxDelaySec=600
`;
/** Has every boot start the unit from the moment it is written: an enabled one would first wait for the one command. */
const AT_EVERY_BOOT = `[Unit]\nWants=${UNIT}\n`;

/**
 * What a host is brought from Ubuntu's own archive, whether or not the provider's image holds it: Docker with Compose,
 * which run its components, and AppArmor, which Docker confines them with and only recommends; polkit, which reads the
 * agent's one rule; curl and the roots it and the agent know the product's address by.
 */
const PACKAGES = 'apparmor ca-certificates curl docker-compose-v2 docker.io polkitd';

/** A file as cloud-init is told of one. */
type RootsFile = Record<'path' | 'owner' | 'permissions' | 'content', string>;

/** Who reads the company's private images, and at which registry. */
type Reader = { readonly registry: string; readonly user: string; readonly token: string };
/** The registry as an image names it, then a user with no colon, which is what ends his name in a sign-in, then a token. */
const READER = /^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}) ([!-9;-~]+) ([!-~]+)$/;

type Preparation = {
  readonly server: string;
  readonly token: string;
  readonly door: string;
  readonly program: string;
  /** the release signer's public key in hex, or null while there is none: the host then applies no release */
  readonly signer: string | null;
  /** null while there is none: the host then brings public images only */
  readonly reader: Reader | null;
};

/** The provider's first-boot data for a host: a cloud-config in JSON, which YAML reads as it stands. */
export function firstBootDocument({ server, token, door, program, signer, reader }: Preparation): string {
  const files = [rootsFile(ENROLLMENT_FILE, JSON.stringify({ v: 1, server, token, door, ...(signer ? { signer } : {}) }))];
  if (reader) files.push(rootsFile(REGISTRY_FILE, JSON.stringify(signInOf(reader))));
  files.push(rootsFile(IMAGES_FILE, IMAGES_ON_DISK), rootsFile(SCRIPT, preparesHost(door, program)));
  // systemd warns of a unit that others may not read
  files.push(rootsFile(`${UNITS}/${UNIT}`, UNTIL_READY, '0644'));
  files.push(rootsFile(`${UNITS}/multi-user.target.d/uwu-first-boot.conf`, AT_EVERY_BOOT, '0644'));
  const told = { bootcmd: [WAITED_FOR], write_files: files, runcmd: [`systemctl start ${UNIT}`] };
  return `#cloud-config\n${JSON.stringify(told)}\n`;
}

/** A file only Root writes, and nobody else reads unless told so. */
function rootsFile(path: string, content: string, permissions = '0600'): RootsFile {
  return { path, owner: 'root:root', permissions, content };
}

/** Docker's own file of sign-ins, holding one. Its hub's stands under an older address than the hub's images do. */
function signInOf({ registry, user, token }: Reader): object {
  const known = registry === 'docker.io' ? 'https://index.docker.io/v1/' : registry;
  return { auths: { [known]: { auth: btoa(`${user}:${token}`) } } };
}

/** Whom the setting's text names, or null when it names nobody. */
function readerIn(text: string): Reader | null {
  const [, registry, user, token] = READER.exec(text) ?? [];
  return registry && user && token ? { registry, user, token } : null;
}

/**
 * The packages, nobody asked anything, and a file the host has its own way stays its own.
 *
 * A power cut leaves some of them half done. dpkg ends what it can by itself and answers 1 for a package it cannot, which
 * apt then does: it brings what a package was unpacked ahead of, and unpacks again the one the cut fell in, which has to
 * be named, since apt takes it for installed. `runtime/agent/tests/rehearsal/packages.sh` makes each of these. dpkg's
 * other answers are no work for apt: 2 is a lock that another program holds, as Ubuntu's own upgrade does in a server's
 * first minutes, and going on would take away what that one is unpacking.
 *
 * A download that a cut spoiled, which apt would find bad at every try and never bring again, goes with the try that
 * failed: an update that is told of no source keeps no list. apt does it behind its own lock, so the lists that another
 * is fetching just then, as Ubuntu's own update does in those minutes too, are let be.
 */
function bringPackages(): string[] {
  const install = 'apt-get --quiet --yes --option Dpkg::Options::=--force-confold --no-install-recommends install';
  const noSource = '--option Dir::Etc::SourceList=/dev/null --option Dir::Etc::SourceParts=/dev/null';
  const flagged = "dpkg-query --show --showformat '${db:Status-Eflag} ${binary:Package}\\n'";
  return [
    'export DEBIAN_FRONTEND=noninteractive',
    'dpkg --force-confold --configure -a || [ $? -eq 1 ]',
    `again=$(${flagged} | sed -n 's/^reinstreq /--reinstall /p')`,
    `apt-get --quiet update && ( ${install} --fix-broken; ${install} $again ${PACKAGES} ) || { apt-get --quiet ${noSource} update && apt-get clean; exit 1; }`,
  ];
}

/**
 * `SCRIPT`, for `sh`: each step is taken only if the one before it worked, so a host Docker did not come to is left
 * with no agent. It says each step as it takes it. `runtime/agent/tests/first-boot.sh` runs it.
 */
function preparesHost(door: string, program: string): string {
  const once = `--fail --silent --show-error --proto '=https' --max-filesize ${PROGRAM_BYTES_MAX} --max-time 300`;
  const steps = [
    'set -ex',
    'mount -o remount,async /',
    ...bringPackages(),
    // a Docker that does not start is an error of its own: its package says nothing of it
    'systemctl enable --now docker.service',
    `curl ${once} --output ${BROUGHT} '${door}/agent/uwu-agent-${program}'`,
    `echo '${program}  ${BROUGHT}' | sha256sum --check --strict --quiet`,
    `install -m 0755 ${BROUGHT} ${PROGRAM}`,
    // the units, the user they run as and the one rule that user is under, all held in the program (`src/host_files.rs`)
    `${PROGRAM} setup`,
    'systemd-sysusers /etc/sysusers.d/uwu-agent.conf',
    'systemctl daemon-reload',
    'systemctl enable uwu-agent.service',
    // the product lets a host in by its key once, so all it runs the agent by outlives a power cut from here on
    'sync',
    `touch ${READY}`,
    'systemctl start uwu-agent.service',
  ];
  return `${steps.join('\n')}\n`;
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
  const named = opsRegistryReader();
  const reader = named ? readerIn(named) : null;
  if (!door || !program || (release && !signer) || (named && !reader)) return { ok: false, why: 'agent-unset' };
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_agent_open', { p_server: server, p_generation: generation, p_minutes: TOKEN_MINUTES });
  if (error) return { ok: false, why: 'unread', detail: `${error.code ?? ''} ${error.message}`.trim() };
  const read = openedSchema.safeParse(data);
  if (!read.success) return { ok: false, why: 'unread', detail: 'ops_agent_open answered what the door cannot read' };
  const [said] = read.data;
  if (said.verdict !== 'opened') return { ok: false, why: said.verdict };
  const cloudInit = firstBootDocument({ server, token: said.token, door, program, signer: signer?.hex ?? null, reader });
  return { ok: true, data: { cloudInit } };
}

/** This deployment's dashboard origin, or null when it is not an https address a host may be sent to. */
function ownAddress(): string | null {
  const address = httpsAddress.safeParse(dashboardUrl());
  return address.success ? new URL(address.data).origin : null;
}

/**
 * A provider may repeat what it was sent in the reason it gives, whole or cut short. Neither the token, which is hex,
 * nor the sign-in, which is base64, reaches a log.
 */
export const hideTokens = (text: string): string => text.replace(/[0-9a-f]{16,}|[A-Za-z0-9+/]{24,}/g, '[hidden]');
