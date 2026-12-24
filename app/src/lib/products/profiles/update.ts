import { z } from 'zod';

import { canonicalJson, digestOf } from '@/lib/crypto/canonical';

import type { OpenArtifact } from './install';

/**
 * ── A new release for a copy its owner may have changed ─────────────────────
 *
 * A copy is its owner's. A new release is offered with everything it would change, step by step, and beside it what the
 * owner changed since the release they took. An edited copy is replaced only on a yes that names the copy and the
 * release that were shown, so a yes given before another edit is no yes (`NewVisionRust/MASTER-PLAN.md` §7, "Manual
 * ownership"). Nothing is written here: taking an update hands back the document to import.
 */

export type Change =
  | { readonly step: string; readonly change: 'added' | 'removed' | 'changed' | 'rewired' }
  | { readonly step: null; readonly change: 'settings' };

export type UpdateAsk = {
  /** the name of the product's document in its packages */
  readonly file: string;
  /** the build the copy was made from */
  readonly base: OpenArtifact;
  /** the copy as it is on its owner's engine now */
  readonly copy: unknown;
  readonly next: OpenArtifact;
};

export type Offer = {
  /** the digests of the release the copy came from, of the one offered, and of the copy as it was shown */
  readonly from: string;
  readonly to: string;
  readonly copy: string;
  /** what the owner changed since they took the copy */
  readonly edits: readonly Change[];
  /** what the copy would become */
  readonly preview: readonly Change[];
};

/** `not-a-copy`: the three are not one product's portable builds and a document of it; `no-way`: the release does not take over from this one. */
export type Offered = { readonly ok: true; readonly offer: Offer } | { readonly ok: false; readonly why: 'not-a-copy' | 'no-way' };

/** The person's yes to an offer they were shown. */
export type Yes = Pick<Offer, 'copy' | 'to'>;

export type Taken = { readonly ok: true; readonly document: unknown } | { readonly ok: false; readonly why: 'not-a-copy' | 'no-way' | 'edited' };

/** Read loosely: an engine writes more on a document than it was given, and an owner may add what no product ships. */
const documentSchema = z.looseObject({
  nodes: z.array(z.looseObject({ name: z.string() })).refine((nodes) => new Set(nodes.map(({ name }) => name)).size === nodes.length),
  connections: z.record(z.string(), z.unknown()),
  settings: z.record(z.string(), z.unknown()),
});
type AnyDocument = z.output<typeof documentSchema>;

/** What an engine writes on a step, or its owner has to: where it stands, its ids and its keys. */
const ENGINE_BOUND = ['id', 'position', 'credentials', 'webhookId'];

const sameValue = (a: unknown, b: unknown): boolean => canonicalJson(a ?? null) === canonicalJson(b ?? null);
const unbound = (step: object) => Object.fromEntries(Object.entries(step).filter(([name]) => !ENGINE_BOUND.includes(name)));

function changesBetween(before: AnyDocument, after: AnyDocument): readonly Change[] {
  const [old, now] = [before, after].map(({ nodes }) => new Map(nodes.map((step) => [step.name, step])));
  const steps = [...new Set([...old!.keys(), ...now!.keys()])].sort().flatMap((step): readonly Change[] => {
    const [was, is] = [old!.get(step), now!.get(step)];
    if (was === undefined) return [{ step, change: 'added' }];
    if (is === undefined) return [{ step, change: 'removed' }];
    const isRewired = !sameValue(before.connections[step], after.connections[step]);
    return [...(sameValue(unbound(was), unbound(is)) ? [] : [{ step, change: 'changed' as const }]), ...(isRewired ? [{ step, change: 'rewired' as const }] : [])];
  });
  return [...steps, ...(sameValue(before.settings, after.settings) ? [] : [{ step: null, change: 'settings' as const }])];
}

type Shown = { readonly offer: Offer; readonly document: AnyDocument };

async function show({ file, base, copy, next }: UpdateAsk): Promise<Shown | Extract<Offered, { ok: false }>> {
  const [from, to] = [base.release, next.release];
  const isOneProduct = base.profile === 'portable' && next.profile === 'portable' && from.manifest.product === to.manifest.product;
  const [shipped, held, offered] = [base.pack.files[file], copy, next.pack.files[file]].map((document) => documentSchema.safeParse(document).data);
  if (!isOneProduct || !shipped || !held || !offered) return { ok: false, why: 'not-a-copy' };
  if (!to.manifest.migratesFrom.includes(from.manifest.version)) return { ok: false, why: 'no-way' };
  const offer = { from: from.digest, to: to.digest, copy: await digestOf(held), edits: changesBetween(shipped, held), preview: changesBetween(held, offered) };
  return { offer, document: offered };
}

/** What a new release would do to a copy, for its owner to look at. */
export async function offerUpdate(ask: UpdateAsk): Promise<Offered> {
  const shown = await show(ask);
  return 'offer' in shown ? { ok: true, offer: shown.offer } : shown;
}

/** The document to import in the copy's place; for an edited copy, only on its owner's yes to this copy and this release. */
export async function takeUpdate(ask: UpdateAsk, yes: Yes | null): Promise<Taken> {
  const shown = await show(ask);
  if (!('offer' in shown)) return shown;
  const { offer, document } = shown;
  const isAgreed = yes !== null && yes.copy === offer.copy && yes.to === offer.to;
  return offer.edits.length === 0 || isAgreed ? { ok: true, document } : { ok: false, why: 'edited' };
}
