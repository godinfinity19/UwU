import { z } from 'zod'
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
  ENCODE_NODE,
  classifyExecution,
  classifyWorkflowName,
  currentStepIndex,
  stepLabel,
  stepsFor,
  taskLabel,
  totalSteps,
} from './steps'
import type {
  ActivePipeline,
  PipelineCounts,
  PipelineSnapshot,
  PipelineStep,
  RecentRun,
  RunOutcome,
  ServerState,
  TaskKind,
} from './types'
import type { Platform } from '@/types/db'

/**
 * Aggregate the real, current pipeline state from read-only sources: the n8n
 * executions API (authoritative for "which step / running / failed") enriched
 * with our DB counters. Pure reads — polling this NEVER touches a live encode.
 *
 * Since the three workflows became ONE ("Reels Factory — Unified"), a task's kind
 * comes from the trigger node that ran, which lives in an execution's *detail*.
 * Detail fetches are therefore budgeted (see DETAIL_BUDGET) and terminal details
 * are cached forever — they are immutable, so the feed self-classifies within a
 * poll or two and then costs nothing.
 */

const RECENT_LIMIT = 15
const DETAIL_CALL_CAP = 4 // running executions we render a step-detail card for
const ERROR_DETAIL_CAP = 4 // recent failures we pull real error text + clipId from
const DETAIL_BUDGET = 10 // hard ceiling on NETWORK detail fetches per snapshot
const ERROR_RECENCY_MS = 30 * 60 * 1000
const STUCK_FACTOR = 2.2 // a run is suspect once it exceeds this × its kind's average

const RUNNING_STATES = new Set(['running', 'waiting', 'new'])
const TERMINAL_STATES = new Set(['success', 'error', 'crashed', 'canceled'])

const EMPTY_COUNTS: PipelineCounts = { clipsToday: 0, draftsPending: 0, clipsTotal: 0 }

/**
 * Per-kind time profile. WHY per-kind rather than one global number: a publish is
 * seconds-to-minutes while a reels run is ~15 minutes. Borrowing the reels average
 * would promise a 15-minute upload ETA and would call a hung publish "normal" for
 * 40 minutes — which is exactly how a dead publish sat unnoticed.
 */
type KindTiming = {
  /** ETA baseline before this kind has any successful run to average. */
  defaultEtaSec: number | null
  /** Never flag as stuck before this, however fast the average. */
  stuckMinSec: number
  /** Always flag as stuck after this — also the threshold when we have no average. */
  stuckMaxSec: number
}

const TIMING: Readonly<Record<TaskKind, KindTiming>> = {
  reels: { defaultEtaSec: 900, stuckMinSec: 600, stuckMaxSec: 3000 },
  resolver: { defaultEtaSec: 20, stuckMinSec: 60, stuckMaxSec: 300 },
  // 15 min matches the reconciler's timeout, so "stuck" and "reverted" agree.
  publish: { defaultEtaSec: 90, stuckMinSec: 180, stuckMaxSec: 900 },
  other: { defaultEtaSec: null, stuckMinSec: 300, stuckMaxSec: 1800 },
}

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

/** An execution plus everything we resolved about it this sweep. */
type EnrichedExecution = N8nExecution & {
  kind: TaskKind
  label: string
  detail: N8nExecutionDetail | null
  platform: Platform | null
  clipId: string | null
}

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

// ── publish metadata (from the webhook body the dashboard POSTed) ────────────
// The dashboard sends { clipId, platform, storageUrl, platformToken }; the first
// two are how an execution is correlated back to a clip.
const PUBLISH_PLATFORMS = ['youtube', 'tiktok', 'facebook'] as const satisfies readonly Platform[]

/**
 * Validated at the boundary (§5). Each field `.catch`es independently so one
 * unrecognised value (an older payload, a new platform) degrades that field to
 * null instead of discarding the rest — but nothing is ever invented.
 */
const publishTriggerBody = z.object({
  clipId: z.string().min(1).optional().catch(undefined),
  platform: z.enum(PUBLISH_PLATFORMS).optional().catch(undefined),
})

type PublishMeta = { platform: Platform | null; clipId: string | null }
const NO_PUBLISH_META: PublishMeta = { platform: null, clipId: null }

function publishMetaOf(kind: TaskKind, detail: N8nExecutionDetail | null): PublishMeta {
  if (kind !== 'publish' || !detail?.triggerBody) return NO_PUBLISH_META
  const parsed = publishTriggerBody.safeParse(detail.triggerBody)
  if (!parsed.success) return NO_PUBLISH_META
  return { platform: parsed.data.platform ?? null, clipId: parsed.data.clipId ?? null }
}

/** Average wall-clock of recent SUCCESSFUL runs, bucketed by kind — ETA baselines. */
function averageByKind(execs: EnrichedExecution[]): Map<TaskKind, number> {
  const buckets = new Map<TaskKind, number[]>()
  for (const e of execs) {
    if (e.status !== 'success') continue
    const d = durationSec(e.startedAt, e.stoppedAt)
    if (d == null || d <= 0) continue
    const list = buckets.get(e.kind)
    if (list) list.push(d)
    else buckets.set(e.kind, [d])
  }
  const averages = new Map<TaskKind, number>()
  for (const [kind, ds] of buckets) {
    averages.set(kind, Math.round(ds.reduce((sum, d) => sum + d, 0) / ds.length))
  }
  return averages
}

function buildSteps(kind: TaskKind, current: number): PipelineStep[] {
  return stepsFor(kind).map((s, index) => ({
    index,
    label: s.label,
    state: index < current ? 'done' : index === current ? 'active' : 'pending',
  }))
}

function stuckThreshold(kind: TaskKind, avg: number | null): number {
  const t = TIMING[kind]
  // No history → the ceiling: better a late warning than a false alarm on a kind
  // we have never measured.
  if (avg == null) return t.stuckMaxSec
  return Math.min(t.stuckMaxSec, Math.max(t.stuckMinSec, avg * STUCK_FACTOR))
}

function buildActivePipeline(
  exec: EnrichedExecution,
  avg: number | null,
  clipTitles: Map<string, string | null>,
  now: number,
): ActivePipeline {
  // `current = -1` means "detail unavailable this poll" (transient n8n blip). We
  // must NOT then assert step 0, which would visibly rewind the bar to 5% /
  // "استلام الطلب"; instead we hold a gentle floor + the time estimate.
  const { kind, detail } = exec
  const total = totalSteps(kind)
  const current = detail ? currentStepIndex(kind, detail.executedNodes, detail.lastNodeExecuted) : -1
  const elapsed = elapsedSec(exec.startedAt, now)
  const baseline = avg ?? TIMING[kind].defaultEtaSec
  const eta = baseline != null ? Math.max(0, baseline - elapsed) : null
  const isEncoding = current >= 0 && (stepsFor(kind)[current]?.nodes.includes(ENCODE_NODE) ?? false)

  // Step-based baseline (mid-step so the bar never sits on a boundary), blended
  // with a time-based estimate when history gives us an ETA. Capped below 100%
  // so a running job never shows "done".
  const stepBased = current < 0 || total === 0 ? 0.1 : (current + 0.5) / total
  const timeBased = eta != null && elapsed + eta > 0 ? elapsed / (elapsed + eta) : 0
  const progress = Math.min(0.98, Math.max(stepBased, timeBased))

  const download = detail?.downloadJson
  const downloadTitle = typeof download?.title === 'string' ? download.title : null
  const videoId = typeof download?.id === 'string' ? download.id : null
  // A publish has no Download node — its human title is the clip being published.
  const clipTitle = exec.clipId ? (clipTitles.get(exec.clipId) ?? null) : null

  return {
    executionId: exec.id,
    kind,
    workflowLabel: exec.label,
    videoTitle: downloadTitle ?? clipTitle,
    videoId,
    platform: exec.platform,
    clipId: exec.clipId,
    currentStepIndex: current,
    currentStepLabel: current < 0 ? 'Processing' : stepLabel(kind, current),
    totalSteps: total,
    steps:
      current < 0
        ? stepsFor(kind).map((s, index) => ({ index, label: s.label, state: 'pending' as const }))
        : buildSteps(kind, current),
    elapsedSec: elapsed,
    etaSec: eta,
    progress,
    isEncoding,
    isStuck: elapsed > stuckThreshold(kind, avg),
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
 * Titles for the clips referenced by publish executions — one batched query, so a
 * publish card/feed row can say *which* clip it is instead of showing a bare id.
 * Best-effort: a title is decoration, never a reason to fail the snapshot.
 */
async function loadClipTitles(orgId: string, clipIds: string[]): Promise<Map<string, string | null>> {
  const titles = new Map<string, string | null>()
  if (!clipIds.length) return titles
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('clips')
      .select('id, title, caption')
      .eq('org_id', orgId)
      .in('id', clipIds)
    if (error) throw new Error(error.message)
    for (const c of data ?? []) titles.set(c.id, c.title ?? c.caption ?? null)
  } catch (e) {
    console.error('[pipeline/status] clip titles failed:', e instanceof Error ? e.message : e)
  }
  return titles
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

const detailKey = (orgId: string, id: string): string => `${orgId}:${id}`

/** A terminal execution's cached detail, or null. Free — no network, no promise. */
function peekDetail(orgId: string, exec: N8nExecution): N8nExecutionDetail | null {
  if (!TERMINAL_STATES.has(exec.status)) return null
  return detailCache.get(detailKey(orgId, exec.id)) ?? null
}

/**
 * A terminal execution's detail (error message, nodes, trigger body) is immutable
 * — fetch it once and reuse it every poll. Running executions are never cached:
 * their runData is still changing. FIFO eviction keeps the map bounded.
 */
async function loadExecutionDetail(
  orgId: string,
  creds: N8nCredentials,
  exec: { id: string; status: N8nExecution['status'] },
): Promise<N8nExecutionDetail | null> {
  const key = detailKey(orgId, exec.id)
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

/**
 * Choose which executions are worth a NETWORK detail fetch this sweep, in priority
 * order, bounded by DETAIL_BUDGET. Anything already cached is free and excluded.
 *
 * WHY a budget at all: classification now needs node data, and naively deep-fetching
 * every execution would multiply our n8n calls by ~15 on every poll. Terminal detail
 * is immutable and cached forever, so a bounded trickle backfills the feed within a
 * couple of polls and then costs nothing — the steady state is ~0 fetches.
 */
function planDetailFetches(orgId: string, executions: N8nExecution[]): N8nExecution[] {
  const needsFetch = (e: N8nExecution): boolean => peekDetail(orgId, e) == null
  // 1. Running executions: they get a card, and their runData is never cacheable.
  const running = executions.filter((e) => e.status === 'running').slice(0, DETAIL_CALL_CAP)
  // 2. Recent failures: the real error text, and the clipId the reconciler settles.
  const failures = executions
    .filter((e) => outcomeOf(e.status) === 'error')
    .slice(0, ERROR_DETAIL_CAP)
    .filter(needsFetch)
  // 3. Backfill: every remaining execution, so it classifies correctly. This
  //    covers past the feed limit on purpose — the per-kind ETA averages are
  //    computed over the whole page, and an unclassified run is a lost sample.
  const backfill = executions.filter(needsFetch)

  const planned = new Map<string, N8nExecution>()
  for (const e of [...running, ...failures, ...backfill]) {
    if (planned.size >= DETAIL_BUDGET) break
    planned.set(e.id, e)
  }
  return [...planned.values()]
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
      if (runningCount === 0) return `${queuedCount} queued — starting soon…`
      const step = active[0]?.currentStepLabel ?? 'Processing'
      return runningCount > 1
        ? `${runningCount} jobs running — ${step}…`
        : `Running now: ${step}…`
    }
    case 'stuck':
      return 'Job is taking longer than usual — it may be stuck.'
    case 'error':
      return 'Last job failed — check the log below.'
    case 'idle':
      return 'No jobs running right now.'
    default:
      return 'Disconnected from n8n.'
  }
}

/** Resolve every execution's kind + label + publish metadata from its detail. */
function enrich(
  executions: N8nExecution[],
  details: Map<string, N8nExecutionDetail | null>,
  names: Map<string, string | null>,
): EnrichedExecution[] {
  return executions.map((e) => {
    const name = e.workflowId ? (names.get(e.workflowId) ?? null) : null
    const detail = details.get(e.id) ?? null
    // Entrypoint first — it is the only honest signal for the unified workflow.
    // The name is a fallback for legacy executions we have no detail for.
    const kind = detail
      ? classifyExecution(detail.executedNodes, detail.lastNodeExecuted)
      : classifyWorkflowName(name)
    return { ...e, kind, label: taskLabel(kind, name), detail, ...publishMetaOf(kind, detail) }
  })
}

async function buildSnapshot(orgId: string): Promise<PipelineSnapshot> {
  const counts = await loadCounts(orgId)

  const creds = await getN8nCredentials(orgId)
  if (!creds) {
    return disconnectedSnapshot(counts, 'Connect n8n from the "Connections & Accounts" page to monitor status.')
  }

  let executions: N8nExecution[]
  let workflows: Map<string, N8nWorkflow>
  try {
    // Executions first — the workflow map is usually a cache hit keyed on them.
    executions = await fetchExecutions(creds)
    workflows = await loadWorkflowMap(orgId, creds, executions)
  } catch (e) {
    console.error('[pipeline/status] n8n unreachable:', e instanceof Error ? e.message : e)
    return disconnectedSnapshot(counts, 'Could not reach n8n right now — status will update automatically once it reconnects.')
  }

  const now = Date.now()
  const fetched = await Promise.all(
    planDetailFetches(orgId, executions).map(
      async (e) => [e.id, await loadExecutionDetail(orgId, creds, e)] as const,
    ),
  )
  const details = new Map<string, N8nExecutionDetail | null>(fetched)
  for (const e of executions) {
    if (!details.has(e.id)) details.set(e.id, peekDetail(orgId, e))
  }

  const names = new Map([...workflows].map(([id, w]) => [id, w.name] as const))
  const enriched = enrich(executions, details, names)

  const averages = averageByKind(enriched)
  const inFlight = enriched.filter((e) => RUNNING_STATES.has(e.status))
  // Only RUNNING executions get a step-detail card (a queued/new one has no
  // progress yet — showing it as a 5% card would be a phantom). Everything else in
  // flight (queued + running beyond the render cap) is folded into queuedCount so
  // no execution is ever counted twice.
  const running = inFlight.filter((e) => e.status === 'running')
  const carded = running.slice(0, DETAIL_CALL_CAP)

  const clipIds = [...new Set(enriched.map((e) => e.clipId).filter((id): id is string => id != null))]
  const clipTitles = await loadClipTitles(orgId, clipIds)

  const active = carded.map((e) =>
    buildActivePipeline(e, averages.get(e.kind) ?? null, clipTitles, now),
  )
  const queuedCount = inFlight.length - active.length

  const recent: RecentRun[] = enriched.slice(0, RECENT_LIMIT).map((e) => {
    const download = e.detail?.downloadJson
    const downloadTitle = typeof download?.title === 'string' ? download.title : null
    return {
      executionId: e.id,
      kind: e.kind,
      workflowLabel: e.label,
      outcome: outcomeOf(e.status),
      startedAt: e.startedAt,
      durationSec: durationSec(e.startedAt, e.stoppedAt),
      errorMessage: e.detail?.errorMessage ?? null,
      platform: e.platform,
      clipId: e.clipId,
      title: downloadTitle ?? (e.clipId ? (clipTitles.get(e.clipId) ?? null) : null),
    }
  })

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
    // The headline average stays the reels one — it is the number the dashboard
    // means by "how long does a video take".
    avgDurationSec: averages.get('reels') ?? null,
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
