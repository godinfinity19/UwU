/**
 * The unified n8n workflow's three entrypoints, expressed as ordered human steps —
 * the single source of truth mapping an n8n node name to its Arabic label
 * (Constitution §1 — one source of truth; §4 — new behaviour is a new list entry,
 * not another conditional).
 *
 * WHY this file no longer looks at the workflow name: the three workflows were
 * consolidated into ONE ("Reels Factory — Unified") with three webhook triggers.
 * Every execution now carries the same name, so the name identifies nothing — a
 * task's kind comes from the trigger node that actually ran (`classifyExecution`).
 *
 * Node names mirror `n8n/workflows/build-unified.mjs` exactly. If a node is
 * renamed there, it must be renamed here in the same commit.
 */

import type { TaskKind } from './types'

/**
 * One user-visible stage. `nodes` is a list, not a single name, because the two
 * publish branches (YouTube / TikTok) run *different* n8n nodes for the *same*
 * stage — see PUBLISH_STEPS.
 */
export type StepSpec = { nodes: readonly string[]; label: string }

/** BRANCH 1 — trigger `Webhook`, path /clip-job. The draft factory. */
const REELS_STEPS: readonly StepSpec[] = [
  { nodes: ['Webhook'], label: 'استلام الطلب' },
  { nodes: ['Download'], label: 'تنزيل الفيديو' },
  { nodes: ['Dedup: find'], label: 'فحص التكرار' },
  { nodes: ['Dedup: gate'], label: 'فحص التكرار والاتجاه' },
  { nodes: ['Save source video'], label: 'حفظ المصدر' },
  { nodes: ['Build prompt'], label: 'تجهيز طلب الذكاء' },
  { nodes: ['AI: pick moments'], label: 'اختيار أفضل اللحظات (AI)' },
  { nodes: ['Parse moments'], label: 'تحليل اللحظات' },
  { nodes: ['Clip'], label: 'قص وتحسين ورفع المقاطع' },
  { nodes: ['Save draft clip'], label: 'حفظ المسودّات' },
]

/** BRANCH 2 — trigger `Trigger (latest)`, path /latest. Picks the newest video. */
const RESOLVER_STEPS: readonly StepSpec[] = [
  { nodes: ['Trigger (latest)'], label: 'استلام الطلب' },
  { nodes: ['List uploads'], label: 'قراءة قائمة الرفع' },
  { nodes: ['Get durations'], label: 'قراءة مدد الفيديوهات' },
  { nodes: ['Pick latest landscape'], label: 'اختيار آخر فيديو أفقي' },
  { nodes: ['Dispatch to pipeline'], label: 'تشغيل خط الإنتاج' },
]

/**
 * BRANCH 3 — trigger `Trigger (publish)`, path /publish.
 *
 * WHY ONE list instead of a per-branch list: after `Route by platform` the graph
 * forks into a YouTube chain (4 nodes) and a TikTok chain (5 nodes), so the two
 * cannot share a 1-node-per-step list. But the user does not care about nodes —
 * they care about stages, and both branches walk the SAME three stages (upload →
 * record the post → flip the clip). So each stage lists both branches' node names
 * and we resolve the step without ever needing to know which branch ran. That
 * removes the branch-detection problem instead of solving it.
 *
 * The branches' purely-internal nodes (`TikTok guard`, `TikTok: measure clip`,
 * `TikTok: init inbox upload`, `TikTok: parse init`, `TikTok: split chunks`) are
 * deliberately UNMAPPED: `currentStepIndex` advances on the furthest *known*
 * node, so an unmapped node correctly leaves the bar parked on the stage it
 * belongs to (all of TikTok's are prep between "fetch the file" and "send the
 * bytes") rather than jumping it forward. This is also what keeps the two
 * unequal-length chains aligned on the same indices.
 */
const PUBLISH_STEPS: readonly StepSpec[] = [
  { nodes: ['Trigger (publish)'], label: 'استلام الطلب' },
  { nodes: ['Get clip'], label: 'جلب المقطع' },
  { nodes: ['Guard'], label: 'تجهيز' },
  { nodes: ['Route by platform'], label: 'توجيه حسب المنصة' },
  { nodes: ['Download clip', 'TikTok: download clip'], label: 'تجهيز الملف' },
  { nodes: ['Upload to YouTube', 'TikTok: upload bytes'], label: 'رفع على المنصة' },
  { nodes: ['Save post', 'TikTok: save post'], label: 'تسجيل المنشور' },
  { nodes: ['Mark clip published', 'TikTok: mark clip published'], label: 'تحديث الحالة' },
]

const STEPS_BY_KIND: Readonly<Record<TaskKind, readonly StepSpec[]>> = {
  reels: REELS_STEPS,
  resolver: RESOLVER_STEPS,
  publish: PUBLISH_STEPS,
  other: [], // an unrecognised entrypoint has no step story to tell — time only
}

/** Trigger node name → kind. The three entrypoints of the unified workflow. */
const TRIGGER_KINDS: Readonly<Record<string, TaskKind>> = {
  Webhook: 'reels',
  'Trigger (latest)': 'resolver',
  'Trigger (publish)': 'publish',
}

const KIND_LABELS: Readonly<Record<TaskKind, string>> = {
  reels: 'إنتاج ريلز',
  resolver: 'جلب آخر فيديو',
  publish: 'نشر', // the UI appends the platform
  other: 'عملية',
}

/** The steps of one kind, in order. */
export function stepsFor(kind: TaskKind): readonly StepSpec[] {
  return STEPS_BY_KIND[kind]
}

/** How many user-visible stages this kind has (0 for an unknown entrypoint). */
export function totalSteps(kind: TaskKind): number {
  return STEPS_BY_KIND[kind].length
}

/** The heaviest step (encoding) — used to show an indeterminate/encoding hint. */
export const ENCODE_NODE = 'Clip'

/** 0-based index of a node within a kind's steps, or -1 if it isn't a known step. */
function stepIndex(kind: TaskKind, node: string | null | undefined): number {
  if (!node) return -1
  return STEPS_BY_KIND[kind].findIndex((s) => s.nodes.includes(node))
}

/**
 * Derive the currently-running step from the set of finished nodes. n8n records a
 * node in `runData` only once it completes, so the node in flight is the one right
 * after the furthest finished node. Clamped to the last step; -1 when the kind has
 * no steps to walk.
 */
export function currentStepIndex(
  kind: TaskKind,
  executedNodes: string[],
  lastNodeExecuted: string | null,
): number {
  const total = totalSteps(kind)
  if (total === 0) return -1
  const furthest = Math.max(
    stepIndex(kind, lastNodeExecuted),
    ...executedNodes.map((n) => stepIndex(kind, n)),
    -1,
  )
  if (furthest < 0) return 0 // running but nothing recorded yet → first step
  return Math.min(furthest + 1, total - 1)
}

export function stepLabel(kind: TaskKind, index: number): string {
  return STEPS_BY_KIND[kind][index]?.label ?? 'جارٍ المعالجة'
}

/** Which kind owns a given node — the secondary signal for `classifyExecution`. */
function kindOfNode(node: string): TaskKind | null {
  const kinds: readonly TaskKind[] = ['reels', 'resolver', 'publish']
  return kinds.find((k) => stepIndex(k, node) >= 0) ?? null
}

/**
 * Classify a task by the ENTRYPOINT that ran, which is the only honest signal now
 * that all three branches live in one workflow. n8n's `runData` is an unordered
 * map, so every executed node is inspected — but exactly one trigger can appear
 * per execution, since the three branches are disconnected sub-graphs.
 *
 * Falls back to `lastNodeExecuted` for runs whose trigger was pruned from runData
 * (n8n's save-data settings can trim it) — a node still identifies its branch.
 */
export function classifyExecution(
  executedNodes: string[],
  lastNodeExecuted: string | null,
): TaskKind {
  for (const node of executedNodes) {
    const kind = TRIGGER_KINDS[node]
    if (kind) return kind
  }
  for (const node of executedNodes) {
    const kind = kindOfNode(node)
    if (kind) return kind
  }
  return (lastNodeExecuted ? kindOfNode(lastNodeExecuted) : null) ?? 'other'
}

/**
 * Legacy fallback for executions we have no node detail for. The three superseded
 * workflows ('YouTube → Reels (draft)', 'YouTube: latest → clip-job', 'YouTube:
 * publish clip') are inactive but their old executions still sit in the feed, and
 * those rows must keep labelling sensibly.
 *
 * WHY 'unified' is matched FIRST and yields 'other': its name contains "Reels" but
 * says nothing about which entrypoint ran — claiming 'reels' is exactly the bug
 * this replaces. 'other' is the honest answer until node detail arrives.
 * 'publish'/'latest' are matched before 'reels' because the legacy names are
 * prefixed "YouTube:" and would otherwise collide.
 */
export function classifyWorkflowName(name: string | null | undefined): TaskKind {
  const n = (name ?? '').toLowerCase()
  if (n.includes('unified')) return 'other'
  if (n.includes('publish')) return 'publish'
  if (n.includes('latest')) return 'resolver'
  if (n.includes('reels')) return 'reels'
  return 'other'
}

/** Friendly Arabic label for a task; 'other' falls back to the raw workflow name. */
export function taskLabel(kind: TaskKind, workflowName: string | null | undefined): string {
  return kind === 'other' ? (workflowName?.trim() || 'عملية') : KIND_LABELS[kind]
}
