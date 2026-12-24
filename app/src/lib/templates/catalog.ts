import type { BuildState, EngineId } from '@/lib/engines/registry';
import type { WorkflowDefinition } from '@/lib/engines/port';
import type { TierId } from '@/lib/entitlements/tiers';

/**
 * ── The workflow template catalogue ────────────────────────────────────────
 *
 * A template is a workflow the control plane can install on a customer's engine for
 * them (ADR-054). The catalogue is code, not a table: a template has a builder
 * function and a version, both of which belong in git, and the product reads
 * one list so the Workflows page and the landing page cannot disagree
 * (ADR-058 — built or Soon, from one source).
 *
 * `built` means a builder exists in `BUILDERS` for every engine the entry
 * names; the type below makes the two drift-proof — mark an entry `built`
 * without a builder and the file stops compiling. Today every entry is `soon`:
 * the catalogue is the roadmap, shown locked, never sold as working.
 */

export type TemplateCategory = 'sales' | 'operations' | 'reporting' | 'content' | 'support';

/** Provider families a template asks the customer to connect — the permissions prompt's vocabulary. */
export const NEED_IDS = ['forms', 'sheets', 'messaging', 'store', 'email', 'calendar', 'video', 'social', 'inbox', 'ai'] as const;
export type NeedId = (typeof NEED_IDS)[number];

export const TEMPLATE_ORDER = [
  'lead-capture',
  'order-confirmation',
  'daily-report',
  'appointment-reminders',
  'content-repost',
  'support-triage',
] as const;
export type TemplateId = (typeof TEMPLATE_ORDER)[number];

export type TemplateEntry = {
  readonly id: TemplateId;
  readonly version: number;
  readonly state: BuildState;
  readonly category: TemplateCategory;
  /** engines a builder exists — or will exist — for */
  readonly engines: readonly EngineId[];
  /** provider families the customer will be asked to connect, for the permissions prompt */
  readonly needs: readonly NeedId[];
  /**
   * the owner's rank for it, which sets the units it holds of a package (ADR-185); `undecided` until he gives one, and
   * then no package takes it, so nothing is sold at a rank nobody set
   */
  readonly tier: TierId | 'undecided';
};

export const TEMPLATE_REGISTRY = {
  'lead-capture': { id: 'lead-capture', version: 1, state: 'soon', category: 'sales', engines: ['n8n'], needs: ['forms', 'sheets', 'messaging'], tier: 'undecided' },
  'order-confirmation': { id: 'order-confirmation', version: 1, state: 'soon', category: 'operations', engines: ['n8n'], needs: ['store', 'messaging'], tier: 'undecided' },
  'daily-report': { id: 'daily-report', version: 1, state: 'soon', category: 'reporting', engines: ['n8n'], needs: ['sheets', 'email'], tier: 'undecided' },
  'appointment-reminders': { id: 'appointment-reminders', version: 1, state: 'soon', category: 'operations', engines: ['n8n'], needs: ['calendar', 'messaging'], tier: 'undecided' },
  'content-repost': { id: 'content-repost', version: 1, state: 'soon', category: 'content', engines: ['n8n'], needs: ['video', 'social'], tier: 'undecided' },
  'support-triage': { id: 'support-triage', version: 1, state: 'soon', category: 'support', engines: ['n8n'], needs: ['inbox', 'ai'], tier: 'undecided' },
} as const satisfies Record<TemplateId, TemplateEntry>;

type TemplateState<K extends TemplateId> = (typeof TEMPLATE_REGISTRY)[K]['state'];
export type BuiltTemplateId = { [K in TemplateId]: TemplateState<K> extends 'built' ? K : never }[TemplateId];

/** Produces the engine-native document for one template on one engine. */
export type TemplateBuilder = (input: { readonly orgId: string; readonly label: string }) => WorkflowDefinition;

type EnginesOf<K extends TemplateId> = (typeof TEMPLATE_REGISTRY)[K]['engines'][number];

/**
 * Builders per built template, one per engine the entry names. Typed over
 * `BuiltTemplateId`, which is `never` while nothing is built — so this record
 * is empty by construction and must grow, for every listed engine, the moment
 * an entry above flips to `built`.
 */
export const BUILDERS: { readonly [K in BuiltTemplateId]: { readonly [E in EnginesOf<K>]: TemplateBuilder } } = {};

/** The registry read through its contract type, so a literal `'soon'` can still be compared with `'built'`. */
const ENTRIES: Record<TemplateId, TemplateEntry> = TEMPLATE_REGISTRY;

export function templateState(id: TemplateId): BuildState {
  return ENTRIES[id].state;
}

/** The tiers the owner has decided, the one ranking admission reads: a workflow he has not ranked is missing from it. */
export function decidedTiers(entries: Readonly<Record<TemplateId, Pick<TemplateEntry, 'tier'>>> = ENTRIES): ReadonlyMap<TemplateId, TierId> {
  return new Map(
    TEMPLATE_ORDER.flatMap((id): [TemplateId, TierId][] => {
      const { tier } = entries[id];
      return tier === 'undecided' ? [] : [[id, tier]];
    }),
  );
}

export function isTemplateId(value: string): value is TemplateId {
  return (TEMPLATE_ORDER as readonly string[]).includes(value);
}

export function isBuiltTemplate(id: TemplateId): id is BuiltTemplateId {
  return ENTRIES[id].state === 'built';
}

export function templatesIn(state: BuildState): TemplateEntry[] {
  return TEMPLATE_ORDER.map((id) => ENTRIES[id]).filter((t) => t.state === state);
}

export function builderFor(id: TemplateId, engine: EngineId): TemplateBuilder | null {
  if (!isBuiltTemplate(id)) return null;
  const builders: Partial<Record<EngineId, TemplateBuilder>> = BUILDERS[id];
  return builders[engine] ?? null;
}
