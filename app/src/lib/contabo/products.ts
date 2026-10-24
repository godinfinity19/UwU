/**
 * ── What can be ordered from Contabo ─────────────────────────────────────────
 *
 * The allowlist the adapter checks before it sends an order: a product id or a
 * region outside these lists never reaches Contabo. Ids and regions are from
 * Contabo's API reference (api.contabo.com, read 2026-10-24); the sizes are
 * from the price list on contabo.com the owner sent the same day. Prices are
 * not here — what we charge is a pricing decision, and what Contabo charges is
 * read on its own site.
 *
 * Not yet confirmed on a live account (ISSUES `W-31`): that each id orders the
 * size beside it, and which storage (SSD or NVMe) a plan comes with.
 */

export type ContaboProduct = {
  readonly productId: string
  readonly name: string
  readonly vcpu: number
  readonly ramGb: number
  /** SSD; the larger plans can be ordered with half as much NVMe instead */
  readonly diskGb: number
}

/** Cloud VPS, smallest first. Cloud VPS 4 is what a managed server starts on (8 GB, as the owner asked). */
export const CLOUD_VPS: readonly ContaboProduct[] = [
  { productId: 'V153', name: 'Cloud VPS 4', vcpu: 4, ramGb: 8, diskGb: 100 },
  { productId: 'V154', name: 'Cloud VPS 6', vcpu: 6, ramGb: 12, diskGb: 200 },
  { productId: 'V155', name: 'Cloud VPS 8', vcpu: 8, ramGb: 24, diskGb: 300 },
  { productId: 'V156', name: 'Cloud VPS 12', vcpu: 12, ramGb: 48, diskGb: 400 },
  { productId: 'V157', name: 'Cloud VPS 16', vcpu: 16, ramGb: 64, diskGb: 500 },
  { productId: 'V158', name: 'Cloud VPS 18', vcpu: 18, ramGb: 96, diskGb: 600 },
]

/** Contabo's region codes. `EU` costs nothing extra; the others may (the UK did, $1.48 a month, on 2026-10-24). */
export const CONTABO_REGIONS = ['EU', 'US-central', 'US-east', 'US-west', 'SIN', 'UK', 'AUS', 'JPN', 'IND'] as const
export type ContaboRegion = (typeof CONTABO_REGIONS)[number]

/** Month by month: a customer who leaves never leaves us paying for a year (the owner, 2026-10-24). */
export const CONTRACT_MONTHS = 1

export function isContaboProduct(id: string): boolean {
  return CLOUD_VPS.some((product) => product.productId === id)
}

export function isContaboRegion(region: string): region is ContaboRegion {
  return (CONTABO_REGIONS as readonly string[]).includes(region)
}
