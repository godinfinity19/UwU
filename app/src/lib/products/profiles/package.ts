import { z } from 'zod';

import { canonicalJson } from '@/lib/crypto/canonical';

import type { ProductDocument, ProductSource, Step } from './source';

/**
 * ── What each build ships ───────────────────────────────────────────────────
 *
 * A package is a few named JSON files in one canonical text, so the same product is the same bytes. The managed one is
 * the document as the company runs it. The portable one leaves out what ties a step to one engine, its stored
 * credentials and its webhook's id, and says instead which connections of their own the customer makes, and where.
 */

/** Which connections a customer makes for a portable package, and the steps that use each. */
export const SETUP_FILE = 'setup.json';

export type ProductPackage = { readonly files: { readonly [name: string]: unknown } };

const setupSchema = z.strictObject({
  connections: z.array(z.strictObject({ type: z.string().min(1), name: z.string().min(1), nodes: z.array(z.string().min(1)).min(1) })),
});
export type Setup = z.output<typeof setupSchema>;

const credentialsSchema = z.record(z.string(), z.object({ name: z.string().min(1) }));
const packageSchema = z.strictObject({ files: z.record(z.string(), z.unknown()) });

/** A step as any engine could hold it. A reference it cannot read stays where it is, for the scan to refuse. */
function unbound(step: Step & { readonly webhookId?: unknown }): Step {
  const { credentials, webhookId: _webhookId, ...free } = step;
  return credentials === undefined || credentialsSchema.safeParse(credentials).success ? free : { ...free, credentials };
}

function setupFor(nodes: readonly Step[]): Setup {
  const uses = nodes.flatMap(({ name: node, credentials }) =>
    Object.entries(credentialsSchema.safeParse(credentials).data ?? {}).map(([type, { name }]) => ({ type, name, node })),
  );
  const byConnection = Map.groupBy(uses, ({ type, name }) => JSON.stringify([type, name]));
  return { connections: [...byConnection.values()].map((same) => ({ type: same[0]!.type, name: same[0]!.name, nodes: same.map(({ node }) => node) })) };
}

export function managedPackage({ file, document }: ProductSource): ProductPackage {
  return { files: { [file]: document } };
}

export function portablePackage({ file }: ProductSource, document: ProductDocument): ProductPackage {
  return { files: { [file]: { ...document, nodes: document.nodes.map(unbound) }, [SETUP_FILE]: setupFor(document.nodes) } };
}

export function bytesOf(pack: ProductPackage): Uint8Array {
  return new TextEncoder().encode(canonicalJson(pack));
}

/** The package some bytes hold, or null when they hold none. */
export function readPackage(bytes: Uint8Array): ProductPackage | null {
  try {
    const parsed = packageSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The connections a setup file asks for, or null when it is no setup file. */
export function readSetup(content: unknown): Setup | null {
  const parsed = setupSchema.safeParse(content);
  return parsed.success ? parsed.data : null;
}
