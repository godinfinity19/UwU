import { z } from 'zod';

import { ENGINE_ORDER } from '@/lib/engines/registry';
import type { Resources } from '@/lib/entitlements/capacity';
import { PLATFORM_ORDER } from '@/lib/publishing/platforms';
import { NEED_IDS, TEMPLATE_ORDER } from '@/lib/templates/catalog';

/**
 * ── What a product release says of itself, version 1 ────────────────────────
 *
 * One document for one release of one product (`NewVisionRust/MASTER-PLAN.md` §7, "Minimum manifest"): who may see it,
 * what it needs of an engine and a server, what it may do, and the digest of every artifact it is made of. It is read
 * strictly, so a member nobody knows is refused rather than passed over. A list that is a set may hold a name once and
 * is kept sorted, so a release has one spelling and one digest. What the customer chose is never here: settings are a
 * revision of their own. The right a release needs is its product's (`rightsFor`), so no member of it says so again.
 *
 * The agent's own manifest (`runtime/agent/src/release.rs`) says what one server should run now; this one says what a
 * product is, and both write versions as `from` and `below`. Framework-free.
 */

/** Where a release may deliver: a publishing platform, or the test destination that reaches nobody. */
const DESTINATIONS = ['test', ...PLATFORM_ORDER] as const;
/** `watch`: something new at a source the customer chose, as a channel's next video. */
const TRIGGERS = ['manual', 'schedule', 'watch'] as const;
/** What the company's agent puts on a server for a product, beside the engine. */
const COMPONENTS = ['agent', 'media', 'vault-runtime'] as const;

/** The two builds every release is made as: run by the company, or handed over. An artifact is known by the build it is. */
export const PROFILES = ['managed', 'portable'] as const;
export type Profile = (typeof PROFILES)[number];

/**
 * Why a portable copy goes without a feature: it is the company's function, and the copy has no connection of its own
 * to it; the company's own side does it, and a copy has no tie to that side; or the source of the material allows it
 * by its official way alone.
 */
export const LIMIT_REASONS = ['function-not-connected', 'company-side', 'source-policy'] as const;

/** Far above any list a release has a use for: a bound keeps a document from being read without end. */
const MOST_ENTRIES = 32;

const HEX_64 = /^[0-9a-f]{64}$/;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

const whole = z.number().int().nonnegative();
const releaseNumber = z.number().int().min(1);
const name = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const version = z.string().regex(VERSION);
/** A function's id, in the vault's own spelling, or any other feature a person could miss. */
const feature = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/);

const ascending = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

/** A list where each entry is known by its key once, kept in the keys' order whatever order it was written in. */
function setOf<Entry extends z.ZodType>(entry: Entry, keyOf: (value: z.output<Entry>) => string | number) {
  return z
    .array(entry)
    .max(MOST_ENTRIES)
    .refine((entries) => new Set(entries.map(keyOf)).size === entries.length)
    .transform((entries) => [...entries].sort((a, b) => ascending(keyOf(a), keyOf(b))));
}

const itself = <T extends string | number>(value: T): T => value;

function isBefore(a: string, b: string): boolean {
  const [left, right] = [a.split('.').map(Number), b.split('.').map(Number)];
  const at = left.findIndex((part, index) => part !== right[index]);
  return at >= 0 && (left[at] ?? 0) < (right[at] ?? 0);
}

/** The versions of one program a release runs with: from `from`, and below `below` when it is set. */
const range = { from: version, below: version.nullable() };
const isRange = ({ from, below }: { readonly from: string; readonly below: string | null }): boolean =>
  below === null || isBefore(from, below);
const byId = ({ id }: { readonly id: string }): string => id;

type Exported = {
  readonly export: 'managed-only' | 'portable';
  readonly functions: readonly string[];
  readonly limits: readonly { readonly feature: string }[];
  readonly artifacts: readonly { readonly name: string }[];
};

/** A portable release has a portable build and a limit for each function it calls; a managed-only one has neither. */
function isPortableAsSaid({ export: rule, functions, limits, artifacts }: Exported): boolean {
  const hasBuild = artifacts.some((artifact) => artifact.name === 'portable');
  if (rule === 'managed-only') return !hasBuild && limits.length === 0;
  return hasBuild && functions.every((id) => limits.some((limit) => limit.feature === id));
}

const manifestSchema = z
  .strictObject({
    v: z.literal(1),
    product: z.enum(TEMPLATE_ORDER),
    version: releaseNumber,
    /** a public release is the catalogue's; a private one exists for its organisation alone */
    edition: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('public') }),
      z.strictObject({ kind: z.literal('private'), org: z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) }),
    ]),
    /** the commit the release was built from */
    source: z.string().regex(/^[0-9a-f]{40}$/),
    /** the versions of the product's settings it reads */
    settings: setOf(releaseNumber, itself),
    engines: setOf(z.strictObject({ id: z.enum(ENGINE_ORDER), ...range }).refine(isRange), byId),
    components: setOf(z.strictObject({ id: z.enum(COMPONENTS), ...range }).refine(isRange), byId),
    /** the capability slots the customer fills with a connection of their own */
    capabilities: setOf(z.enum(NEED_IDS), itself),
    /** the company's own functions it calls, each a right of its own */
    functions: setOf(feature, itself),
    resources: z.strictObject({ millicpus: whole, memoryMb: whole, scratchMb: whole, stages: whole }) satisfies z.ZodType<Resources>,
    triggers: setOf(z.enum(TRIGGERS), itself),
    destinations: setOf(z.enum(DESTINATIONS), itself),
    /** whether a person approves each delivery, or activating the product is their one approval */
    approval: z.enum(['none', 'each-delivery']),
    export: z.enum(['managed-only', 'portable']),
    /** what the portable build cannot do, each with its reason: said before it is taken, and what the copy answers when asked */
    limits: setOf(z.strictObject({ feature, state: z.literal('unavailable'), why: z.enum(LIMIT_REASONS) }), (limit) => limit.feature),
    artifacts: setOf(z.strictObject({ name, sha256: z.string().regex(HEX_64), bytes: whole }), (artifact) => artifact.name),
    /** the public key its signature is checked with, in hex, as the agent's keys are named; or that nobody signed it */
    signer: z.union([z.literal('unsigned'), z.string().regex(HEX_64)]),
    /** the releases whose settings and state this one can take over */
    migratesFrom: setOf(releaseNumber, itself),
    /** the release put back when this one fails, or null when that one could not read what this one wrote */
    rollback: releaseNumber.nullable(),
  })
  .refine((manifest) => [manifest.settings, manifest.engines, manifest.triggers, manifest.destinations, manifest.artifacts].every((list) => list.length > 0))
  .refine(isPortableAsSaid)
  .refine(({ version: own, rollback, migratesFrom }) => [rollback ?? 0, ...migratesFrom].every((earlier) => earlier < own));

export type Manifest = z.output<typeof manifestSchema>;
export type Limit = Manifest['limits'][number];

/** The manifest a document holds, or null when it is not exactly a version 1 manifest. */
export function readManifest(document: unknown): Manifest | null {
  const parsed = manifestSchema.safeParse(document);
  return parsed.success ? parsed.data : null;
}
