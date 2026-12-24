/**
 * ── Built or soon ────────────────────────────────────────────────────────────
 *
 * The one place that says whether each automation engine — and each surface
 * of the control plane the public site names — exists in this codebase today (ADR-058,
 * ISSUES `PRD-8`). The landing page and the dashboard's Connections page both
 * read `state` from here, so the two cannot disagree, and no page writes a
 * "Soon" badge by hand: a page passes an id, the registry answers.
 *
 * Two states, on purpose:
 *   · built — the code exists in this repository. It does NOT mean "running for
 *             you right now": the n8n adapter is built, and whether an n8n host
 *             of ours is up is a fact about a server (customer zero's, ISSUES
 *             `INF-13`), and the Make adapter is built against Make's
 *             reference, not yet against a live account.
 *             Whether something is up is a runtime question the Engines page
 *             answers from real rows; this file only answers whether it is
 *             written.
 *   · soon  — not written. Shown, locked and labelled "Soon"; never sold as
 *             working, never hidden.
 *
 * `home` is the folder under `app/src/lib/` that holds the implementation, or
 * will. `registry.test.ts` checks it in both directions: a `built` entry whose
 * home is missing or empty fails, and so does a `soon` entry whose home has
 * appeared. Shipping an adapter without flipping its badge, or flipping a badge
 * without shipping the adapter, breaks the test run instead of the landing page.
 * (`lib/capability.ts` is kept by hand and has already lied once — ISSUES `W-3`.)
 *
 * No copy lives here. A brand name (`n8n`, `Make`) is a fact and stays with its
 * entry; anything translatable stays with the surface that shows it — the
 * landing's `app/_site/content.ts`, the dashboard's `lib/messages.ts`.
 */

export type BuildState = 'built' | 'soon'

export type EngineId = 'n8n' | 'make' | 'zapier' | 'albato'

/** Non-engine capabilities the public site advertises next to the engines. */
export type SurfaceId =
  | 'storage'
  | 'cloudSlots'
  | 'webhookApi'
  | 'managedServers'
  | 'aiBuilder'
  | 'selfHealing'
  | 'helpCenter'
  | 'discord'

export type RegistryItemId = EngineId | SurfaceId

type Entry = {
  readonly state: BuildState
  /** folder under `app/src/lib/` that holds — or will hold — the implementation */
  readonly home: string
}

export type EngineEntry = Entry & {
  readonly id: EngineId
  /** brand name, the same in every language */
  readonly name: string
}

export type SurfaceEntry = Entry & { readonly id: SurfaceId }

/**
 * Render order wherever engines are listed: the one that works, then the
 * current focus (the project brief names n8n and Make), then the rest.
 */
export const ENGINE_ORDER = ['n8n', 'make', 'zapier', 'albato'] as const satisfies readonly EngineId[]

export const ENGINE_REGISTRY = {
  // Public REST API v1 with the instance's API key: test, run sync, install / switch / remove.
  n8n: { id: 'n8n', name: 'n8n', state: 'built', home: 'n8n' },
  // Public REST API v2 with a personal API token, one zone per connection (ADR-065).
  make: { id: 'make', name: 'Make', state: 'built', home: 'make' },
  zapier: { id: 'zapier', name: 'Zapier', state: 'soon', home: 'zapier' },
  albato: { id: 'albato', name: 'Albato', state: 'soon', home: 'albato' },
} as const satisfies Record<EngineId, EngineEntry>

export const SURFACE_ORDER = [
  'managedServers',
  'storage',
  'cloudSlots',
  'webhookApi',
  'aiBuilder',
  'selfHealing',
  'helpCenter',
  'discord',
] as const satisfies readonly SurfaceId[]

export const SURFACE_REGISTRY = {
  // A server per customer, on our provider account, with n8n kept closed (ADR-080). The hosting
  // port and its Contabo adapter exist (`lib/hosting`, `lib/contabo`, ADR-081); the flow that
  // orders a server when a customer pays — this entry's home — does not.
  managedServers: { id: 'managedServers', state: 'soon', home: 'provisioning' },
  // Files a workflow produces or consumes (exports, reports, media), behind an object-store port.
  // The clip-era R2 client left with ADR-061; the control plane's version is not written.
  storage: { id: 'storage', state: 'soon', home: 'storage' },
  // The customer's own AWS / Google Cloud / Azure storage as a capability slot (ADR-054).
  cloudSlots: { id: 'cloudSlots', state: 'soon', home: 'cloud-slots' },
  // Inbound webhooks and a public API — every `/v2/broker/*` path the site printed.
  webhookApi: { id: 'webhookApi', state: 'soon', home: 'public-api' },
  // Describe a goal, get a workflow: the RAG workflow builder (ADR-054). The rules a plan passes exist
  // (`lib/workflow-builder`, ADR-226); what turns a person's words into a plan and puts it to work, this
  // entry's home, does not.
  aiBuilder: { id: 'aiBuilder', state: 'soon', home: 'ai-builder' },
  // Automatic retries, fault isolation and a named cause for every failed run.
  selfHealing: { id: 'selfHealing', state: 'soon', home: 'self-healing' },
  // Guides and answers people can search, beyond the dashboard's Help page (the support and community centre).
  helpCenter: { id: 'helpCenter', state: 'soon', home: 'help-center' },
  // The community server, and what links it to the product (sign-in, roles, a support bot).
  discord: { id: 'discord', state: 'soon', home: 'discord' },
} as const satisfies Record<SurfaceId, SurfaceEntry>

type EngineState<K extends EngineId> = (typeof ENGINE_REGISTRY)[K]['state']

/**
 * The engines the registry calls built, as a type. A Connections container map
 * keyed by this stops compiling the moment an engine flips to `built` without a
 * real container to show it — there is no way to ship the badge-less card empty.
 */
export type BuiltEngineId = { [K in EngineId]: EngineState<K> extends 'built' ? K : never }[EngineId]

export function isEngineId(id: RegistryItemId): id is EngineId {
  return Object.prototype.hasOwnProperty.call(ENGINE_REGISTRY, id)
}

export function stateOf(id: RegistryItemId): BuildState {
  return isEngineId(id) ? ENGINE_REGISTRY[id].state : SURFACE_REGISTRY[id].state
}

export function isSoon(id: RegistryItemId): boolean {
  return stateOf(id) === 'soon'
}

export function isBuiltEngine(id: EngineId): id is BuiltEngineId {
  return ENGINE_REGISTRY[id].state === 'built'
}

/** The engines in one state, in render order. */
export function enginesIn(state: BuildState): EngineEntry[] {
  return ENGINE_ORDER.map((id) => ENGINE_REGISTRY[id]).filter((entry) => entry.state === state)
}

/** How many of `ids` are built and how many are coming — for derived counts, never typed ones. */
export function tally(ids: readonly RegistryItemId[]): Record<BuildState, number> {
  const out: Record<BuildState, number> = { built: 0, soon: 0 }
  for (const id of ids) out[stateOf(id)] += 1
  return out
}
