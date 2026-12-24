import type { Limit } from '../manifest';

/**
 * ── One product source, two delivery profiles ───────────────────────────────
 *
 * A product is one document of named steps, the workflow itself or a program's own steps, and beside it the few points
 * where a copy that is handed over differs from the one the company runs (`NewVisionRust/MASTER-PLAN.md` §7). Each
 * point owns its steps by name and is written once, with the product. Everything no point owns is the product's core:
 * it is the same step in both builds, so there is never a second source to keep. Types only.
 */

/** Where a run comes from, where its result goes, who publishes it, who the company is to it, and how a new release arrives. */
export const POINTS = ['trigger', 'delivery', 'publisher', 'identity', 'updates'] as const;
export type Point = (typeof POINTS)[number];

/** A step, with whatever else its engine keeps on one. */
export type Step = {
  readonly name: string;
  readonly type: string;
  readonly parameters: object;
  readonly credentials?: object;
  readonly [member: string]: unknown;
};
export type Link = { readonly node: string; readonly type: string; readonly index: number };
/** The steps each step hands on to, an array for each of its outputs, as n8n writes them. */
export type Connections = { readonly [from: string]: { readonly main: readonly (readonly Link[])[] } };

export type ProductDocument = {
  readonly name: string;
  readonly nodes: readonly Step[];
  readonly connections: Connections;
  readonly settings: object;
};

/** What the portable build has in place of a point's steps. */
export type Replacement = {
  readonly nodes: readonly Step[];
  /** what its own steps hand on to */
  readonly connections: Connections;
  /** what the copy goes without for it; a point with no steps in its place has to say one */
  readonly limits: readonly Limit[];
};

/** What a step of a finished portable package may carry. Anything not named here is refused. */
export type Allowance = {
  readonly document: readonly string[];
  readonly settings: readonly string[];
  readonly node: readonly string[];
  /** every type of step, with the parameters it may have */
  readonly types: { readonly [type: string]: readonly string[] };
  /** the hosts an address may name: the product's own components on the customer's server */
  readonly hosts: readonly string[];
};

export type ProductSource = {
  /** the name the document has in a package */
  readonly file: string;
  readonly document: ProductDocument;
  /** the allowlist: the steps each point owns, and may replace */
  readonly points: { readonly [point in Point]: readonly string[] };
  /** what the portable build has at each point; `none` where the product never had that point, so a copy misses nothing */
  readonly portable: { readonly [point in Point]: Replacement | 'none' };
  readonly allowance: Allowance;
};
