import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { getN8nCredentials, type N8nCredentials } from '@/lib/data/connections'
import {
  fetchExecutions,
  fetchWorkflows,
  fetchExecutionDetail,
  type N8nExecution,
  type N8nExecutionDetail,
  type N8nWorkflow,
} from '@/lib/n8n/executions'
import {
  PIPELINE_STEPS,
  TOTAL_STEPS,
  ENCODE_NODE,
  currentStepIndex,
  stepLabel,
  classifyWorkflow,
  friendlyWorkflowLabel,
  type WorkflowKind,
} from './steps'
import type {
  ActivePipeline,
  PipelineCounts,
  PipelineSnapshot,
  PipelineStep,
  RecentRun,
  RunOutcome,
  ServerState,
} from './types'

/**
 * Aggregate the real, current pipeline state from read-only sources: the n8n
 * executions API (authoritative for "which step / running / failed") enriched
 * with our DB counters. Pure reads — polling this NEVER touches a live encode.
 */

const RECENT_LIMIT = 15
const DETAIL_CALL_CAP = 4 // bound how many executions we deep-fetch per snapshot
const ERROR_RECENCY_MS = 30 * 60 * 1000
const STUCK_FALLBACK_SEC = 2400 // ~40 min when we have no historical average
const STUCK_CAP_SEC = 3000 // never flag before ~50 min regardless of average

const RUNNING_STATES = new Set(['running', 'waiting', 'new'])
const TERMINAL_STATES = new Set(['success', 'error', 'crashed', 'canceled'])

const EMPTY_COUNTS: PipelineCounts = { clipsToday: 0, draftsPending: 0, clipsTotal: 0 }

// ── in-memory caches (module-level: Node runtime, single process) ────────────
// Polling hits this service every few seconds per open tab; these caches keep
// repeat polls from re-hitting Supabase/n8n for data that barely changes.
// Failures are never cached — a bad upstream can only ever go stale, not stick.
const SNAPSHOT_TTL_MS = 3_000 // absorbs concurrent tabs polling the same org
const COUNTS_TTL_MS = 20_000 // clip counters don't need 4s freshness
const WORKFLOWS_TTL_MS = 5 * 60 * 1000 // workflow names rarely change
const DETAIL_CACHE_MAX = 100 // FIFO cap so the map can't grow unbounded

type Expiring<T> = { value: T; expiresAt: number }

const snapshotCache = new Map<string, Expiring<PipelineSnapshot>>()
const snapshotInFlight = new Map<string, Promise<PipelineSnapshot>>()
const countsCache = new Map<string, Expiring<PipelineCounts>>()
const workflowCache = new Map<string, Expiring<Map<string, N8nWorkflow>>>()
const detailCache = new Map<string, N8nExecutionDetail>()

type EnrichedExecution = N8nExecution & { kind: WorkflowKind; label: string }

const parseMs = (iso: string | null): number | null => {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

function durationSec(started: string | null, stopped: string | null): number | null {
  const a = parseMs(started)
  const b = parseMs(stopped)
  return a != null && b != null ? Math.max(0, Math.round((b - a) / 1000)) : null
}

function elapsedSec(started: string | null, now: number): number {
  const a = parseMs(started)
  return a != null ? Math.max(0, Math.round((now - a) / 1000)) : 0
}

function outcomeOf(status: N8nExecution['status']): RunOutcome {
  if (status === 'success') return 'success'
  if (status === 'error' || status === 'crashed' || status === 'canceled') return 'error'
  if (RUNNING_STATES.has(status)) return 'running'
  return 'other'
}

/** Average wall-clock of recent successful reels runs — the ETA baseline. */
function averageReelsDuration(execs: EnrichedExecution[]): number | null {
  const durations = execs
    .filter((e) => e.kind === 'reels' && e.status === 'success')
    .map((e) => durationSec(e.startedAt, e.stoppedAt))
    .filter((d): d is number => d != null && d > 0)
  if (!durations.length) return null
  return Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length)
}

function buildSteps(current: number): PipelineStep[] {
  return PIPELINE_STEPS.map((s, index) => ({
    index,
    label: s.label,
    state: index < current ? 'done' : index === current ? 'active' : 'pending',
  }))
}

function stuckThreshold(avg: number | null): number {
  return Math.min(STUCK_CAP_SEC, avg != null ? avg * 2.2 : STUCK_FALLBACK_SEC)
}

function buildActivePipeline(
  exec: EnrichedExecution,
  detail: N8nExecutionDetail | null,
  avg: number | null,
  now: number,
): ActivePipeline {
  // `current = -1` means "detail unavailable this poll" (transient n8n blip). We
  // must NOT then assert step 0, which would visibly rewind the bar to 5% /
  // "استلام الطلب"; instead we hold a gentle floor + the time estimate.
  const known = detail !== null
  const current = known ? currentStepIndex(detail.executedNodes, detail.lastNodeExecuted) : -1
  const elapsed = elapsedSec(exec.startedAt, now)
  const eta = avg != null ? Math.max(0, avg - elapsed) : null
  const isEncoding = current >= 0 && PIPELINE_STEPS[current]?.node === ENCODE_NODE

  // Step-based baseline (mid-step so the bar never sits on a boundary), blended
  // with a time-based estimate when history gives us an ETA. Capped below 100%
  // so a running job never shows "done".
  const stepBased = current < 0 ? 0.1 : (current + 0.5) / TOTAL_STEPS
  const timeBased = eta != null && elapsed + eta > 0 ? elapsed / (elapsed + eta) : 0
  const progress = Math.min(0.98, Math.max(stepBased, timeBased))

  const download = detail?.downloadJson
  const videoTitle = typeof download?.title === 'string' ? download.title : null
  const videoId = typeof download?.id === 'string' ? download.id : null

  return {
    executionId: exec.id,
    workflowLabel: exec.label,
    videoTitle,
    videoId,
    currentStepIndex: current,
    currentStepLabel: current < 0 ? 'جارٍ المعالجة' : stepLabel(current),
    totalSteps: TOTAL_STEPS,
    steps: current < 0 ? PIPELINE_STEPS.map((s, index) => ({ index, label: s.label, state: 'pending' as const })) : buildSteps(current),
    elapsedSec: elapsed,
    etaSec: eta,
    progress,
    isEncoding,
    isStuck: elapsed > stuckThreshold(avg),
  }
}

async function queryCounts(orgId: string): Promise<PipelineCounts> {
  const admin = createSupabaseAdminClient()
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [today, drafts, total] = await Promise.all([
    admin
      .from('clips')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .gte('created_at', since),
    admin
      .from('clips')
      .select('id', { count: 'exact', head: true })
      .eq('org_id', orgId)
      .eq('status', 'draft'),
    admin.from('clips').select('id', { count: 'exact', head: true }).eq('org_id', orgId),
  ])
  // Supabase reports per-query errors as data, not throws — surface them so a
  // failed read is never cached as "0 clips".
  const failure = today.error ?? drafts.error ?? total.error
  if (failure) throw new Error(failure.message)
  return {
    clipsToday: today.count ?? 0,
    draftsPending: drafts.count ?? 0,
    clipsTotal: total.count ?? 0,
  }
}

async function loadCounts(orgId: string): Promise<PipelineCounts> {
  const cached = countsCache.get(orgId)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  try {
    const counts = await queryCounts(orgId)
    countsCache.set(orgId, { value: counts, expiresAt: Date.now() + COUNTS_TTL_MS })
    return counts
  } catch (e) {
    console.error('[pipeline/status] counts failed:', e instanceof Error ? e.message : e)
    // Expired-but-known counts beat zeros during a DB blip.
    return cached?.value ?? EMPTY_COUNTS
  }
}

/**
 * Workflow names change ~never, so serve them from cache for 5 minutes — but
 * refresh early when an execution references a workflowId we don't know yet
 * (a newly created workflow must label correctly on its first run).
 */
async function loadWorkflowMap(
  orgId: string,
  creds: N8nCredentials,
  executions: N8nExecution[],
): Promise<Map<string, N8nWorkflow>> {
  const cached = workflowCache.get(orgId)
  const coversAll =
    cached != null &&
    executions.every((e) => e.workflowId == null || cached.value.has(e.workflowId))
  if (cached && cached.expiresAt > Date.now() && coversAll) return cached.value
  try {
    const map = await fetchWorkflows(creds)
    workflowCache.set(orgId, { value: map, expiresAt: Date.now() + WORKFLOWS_TTL_MS })
    return map
  } catch (e) {
    // Stale names beat a "disconnected" banner when only this call blips.
    if (cached) return cached.value
    throw e
  }
}

/**
 * A terminal execution's detail (error message, nodes) is immutable — fetch it
 * once and reuse it every poll. Running executions are never cached: their
 * runData is still changing. FIFO eviction keeps the map bounded.
 */
async function loadExecutionDetail(
  orgId: string,
  creds: N8nCredentials,
  exec: { id: string; status: N8nExecution['status'] },
): Promise<N8nExecutionDetail | null> {
  const key = `${orgId}:${exec.id}`
  const terminal = TERMINAL_STATES.has(exec.status)
  if (terminal) {
    const hit = detailCache.get(key)
    if (hit) return hit
  }
  const detail = await fetchExecutionDetail(creds, exec.id)
  if (terminal && detail) {
    if (detailCache.size >= DETAIL_CACHE_MAX) {
      const oldest = detailCache.keys().next().value
      if (oldest !== undefined) detailCache.delete(oldest)
    }
    detailCache.set(key, detail)
  }
  return detail
}

function disconnectedSnapshot(counts: PipelineCounts, message: string): PipelineSnapshot {
  return {
    serverState: 'disconnected',
    message,
    activeCount: 0,
    queuedCount: 0,
    active: [],
    recent: [],
    counts,
    avgDurationSec: null,
    generatedAt: new Date().toISOString(),
  }
}

function summarize(
  state: ServerState,
  active: ActivePipeline[],
  runningCount: number,
  queuedCount: number,
): string {
  switch (state) {
    case 'running': {
      if (runningCount === 0) return `${queuedCount} في الطابور — يبدأ قريبًا…`
      const step = active[0]?.currentStepLabel ?? 'المعالجة'
      return runningCount > 1
        ? `${runningCount} فيديوهات قيد المعالجة — ${step}…`
        : `شغّال الآن: ${step}…`
    }
    case 'stuck':
      return 'العملية بتاخد وقت أطول من المعتاد — يمكن تكون معلّقة.'
    case 'error':
      return 'آخر عملية فشلت — راجع السجل بالأسفل.'
    case 'idle':
      return 'مفيش عمليات شغّالة دلوقتي.'
    default:
      return 'غير متصل بـ n8n.'
  }
}

async function buildSnapshot(orgId: string): Promise<PipelineSnapshot> {
  const counts = await loadCounts(orgId)

  const creds = await getN8nCredentials(orgId)
  if (!creds) {
    return disconnectedSnapshot(counts, 'اربط n8n من صفحة «الاتصال والحسابات» عشان تتابع الحالة.')
  }

  let executions: N8nExecution[]
  let workflows: Map<string, N8nWorkflow>
  try {
    // Executions first — the workflow map is usually a cache hit keyed on them.
    executions = await fetchExecutions(creds)
    workflows = await loadWorkflowMap(orgId, creds, executions)
  } catch (e) {
    console.error('[pipeline/status] n8n unreachable:', e instanceof Error ? e.message : e)
    return disconnectedSnapshot(counts, 'تعذّر الوصول لـ n8n الآن — بيتحدّث تلقائيًا لما يرجع.')
  }

  const now = Date.now()
  const enriched: EnrichedExecution[] = executions.map((e) => {
    const name = e.workflowId ? (workflows.get(e.workflowId)?.name ?? null) : null
    return { ...e, kind: classifyWorkflow(name), label: friendlyWorkflowLabel(name) }
  })

  const avg = averageReelsDuration(enriched)
  const inFlight = enriched.filter((e) => e.kind === 'reels' && RUNNING_STATES.has(e.status))
  // Only RUNNING reels get a step-detail card (a queued/new reel has no progress
  // yet — showing it as a 5% card would be a phantom). Everything else in flight
  // (queued + running beyond the render cap) is folded into queuedCount so no
  // execution is ever counted twice.
  const running = inFlight.filter((e) => e.status === 'running')
  const carded = running.slice(0, DETAIL_CALL_CAP)

  // Deep-fetch only the executions we render step detail / an error message for
  // (the 3 most recent failures get their real error text in the log).
  const recentErrors = enriched
    .filter((e) => outcomeOf(e.status) === 'error')
    .slice(0, 3)
    .map((e) => e.id)
  const detailIds = [...new Set([...carded.map((e) => e.id), ...recentErrors])]
  const statusById = new Map(enriched.map((e) => [e.id, e.status] as const))
  const detailEntries = await Promise.all(
    detailIds.map(async (id) => {
      const status = statusById.get(id) ?? 'unknown'
      return [id, await loadExecutionDetail(orgId, creds, { id, status })] as const
    }),
  )
  const details = new Map<string, N8nExecutionDetail | null>(detailEntries)

  const active = carded.map((e) => buildActivePipeline(e, details.get(e.id) ?? null, avg, now))
  const queuedCount = inFlight.length - active.length

  const recent: RecentRun[] = enriched.slice(0, RECENT_LIMIT).map((e) => ({
    executionId: e.id,
    workflowLabel: e.label,
    outcome: outcomeOf(e.status),
    startedAt: e.startedAt,
    durationSec: durationSec(e.startedAt, e.stoppedAt),
    errorMessage: details.get(e.id)?.errorMessage ?? null,
  }))

  // Health precedence: a hung run outranks a healthy running one; anything in
  // flight (running or queued) outranks a stale error; otherwise a recent
  // failure, else idle.
  let serverState: ServerState
  if (active.some((a) => a.isStuck)) serverState = 'stuck'
  else if (inFlight.length > 0) serverState = 'running'
  else {
    const latest = enriched[0]
    const recentlyFailed =
      latest &&
      outcomeOf(latest.status) === 'error' &&
      (parseMs(latest.stoppedAt ?? latest.startedAt) ?? 0) > now - ERROR_RECENCY_MS
    serverState = recentlyFailed ? 'error' : 'idle'
  }

  return {
    serverState,
    message: summarize(serverState, active, running.length, queuedCount),
    activeCount: running.length,
    queuedCount,
    active,
    recent,
    counts,
    avgDurationSec: avg,
    generatedAt: new Date().toISOString(),
  }
}

/**
 * Public entry: short-TTL snapshot cache + single-flight per org. Several open
 * tabs polling the same org must share one upstream sweep, not multiply it.
 * A rejected build is never cached — the next caller retries immediately.
 */
export async function getPipelineStatus(orgId: string): Promise<PipelineSnapshot> {
  const cached = snapshotCache.get(orgId)
  if (cached && cached.expiresAt > Date.now()) return cached.value

  const inFlight = snapshotInFlight.get(orgId)
  if (inFlight) return inFlight

  const build = buildSnapshot(orgId)
    .then((snapshot) => {
      snapshotCache.set(orgId, { value: snapshot, expiresAt: Date.now() + SNAPSHOT_TTL_MS })
      return snapshot
    })
    .finally(() => snapshotInFlight.delete(orgId))
  snapshotInFlight.set(orgId, build)
  return build
}
