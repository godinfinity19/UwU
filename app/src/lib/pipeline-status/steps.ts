/**
 * The clip-job pipeline as an ordered list of human steps — the single source of
 * truth mapping an n8n node name to its Arabic label (Constitution §1 — one
 * source of truth; §4 — extend by editing this list, not scattered conditionals).
 * Order mirrors the linear chain built in `n8n/workflows/build-workflow.mjs`.
 */
export const PIPELINE_STEPS = [
  { node: 'Webhook', label: 'استلام الطلب' },
  { node: 'Download', label: 'تنزيل الفيديو' },
  { node: 'Dedup: find', label: 'فحص التكرار' },
  { node: 'Dedup: gate', label: 'فحص التكرار والاتجاه' },
  { node: 'Save source video', label: 'حفظ المصدر' },
  { node: 'Build prompt', label: 'تجهيز طلب الذكاء' },
  { node: 'AI: pick moments', label: 'اختيار أفضل اللحظات (AI)' },
  { node: 'Parse moments', label: 'تحليل اللحظات' },
  { node: 'Clip', label: 'قص وتحسين ورفع المقاطع' },
  { node: 'Save draft clip', label: 'حفظ المسودّات' },
] as const

export const TOTAL_STEPS = PIPELINE_STEPS.length

/** The heaviest step (encoding) — used to show an indeterminate/encoding hint. */
export const ENCODE_NODE = 'Clip'

/** 0-based index of a node in the pipeline, or -1 if it isn't a known step. */
export function stepIndex(node: string | null | undefined): number {
  if (!node) return -1
  return PIPELINE_STEPS.findIndex((s) => s.node === node)
}

/**
 * Derive the currently-running step from the set of finished nodes. n8n records a
 * node in `runData` only once it completes, so the node in flight is the one right
 * after the furthest finished node. Clamped to the last step.
 */
export function currentStepIndex(executedNodes: string[], lastNodeExecuted: string | null): number {
  const furthest = Math.max(
    stepIndex(lastNodeExecuted),
    ...executedNodes.map(stepIndex),
    -1,
  )
  if (furthest < 0) return 0 // running but nothing recorded yet → first step
  return Math.min(furthest + 1, TOTAL_STEPS - 1)
}

export function stepLabel(index: number): string {
  return PIPELINE_STEPS[index]?.label ?? 'جارٍ المعالجة'
}

/** Kinds of pipeline workflow we recognise, for friendly labels + step display. */
export type WorkflowKind = 'reels' | 'resolver' | 'publish' | 'other'

export function classifyWorkflow(name: string | null | undefined): WorkflowKind {
  const n = (name ?? '').toLowerCase()
  if (n.includes('reels')) return 'reels'
  if (n.includes('latest')) return 'resolver'
  if (n.includes('publish')) return 'publish'
  return 'other'
}

const WORKFLOW_LABELS: Record<WorkflowKind, string> = {
  reels: 'إنتاج ريلز',
  resolver: 'جلب آخر فيديو',
  publish: 'نشر على يوتيوب',
  other: 'عملية',
}

export function friendlyWorkflowLabel(name: string | null | undefined): string {
  const kind = classifyWorkflow(name)
  return kind === 'other' ? (name?.trim() || 'عملية') : WORKFLOW_LABELS[kind]
}
