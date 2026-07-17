/**
 * The client-facing activity snapshot — the typed contract returned by
 * `GET /api/pipeline/status` and rendered by the header notification centre.
 * Kept framework-free so both the service and the UI depend on the shape, not
 * on n8n.
 *
 * Since the n8n workflows were consolidated into ONE unified workflow, a task's
 * kind can no longer be derived from the workflow *name* — every execution
 * carries the same one. It is now derived from the entrypoint (trigger node)
 * that actually ran, and travels with each task as `kind`.
 */

import type { Platform } from '@/types/db'

/** Overall health, in precedence order of what the user cares about. */
export type ServerState =
  | 'running' // at least one task is actively working
  | 'stuck' // a run has been going far longer than usual — likely hung
  | 'error' // the most recent run failed
  | 'idle' // n8n reachable, nothing running
  | 'disconnected' // n8n not configured or unreachable right now

/** Which entrypoint of the unified workflow a task came from. */
export type TaskKind = 'reels' | 'resolver' | 'publish' | 'other'

export type StepState = 'done' | 'active' | 'pending'

export type PipelineStep = {
  index: number
  label: string
  state: StepState
}

/** One in-flight task, with its precise current step and time estimate. */
export type ActivePipeline = {
  executionId: string
  /** Which entrypoint produced this task — drives the icon + step list. */
  kind: TaskKind
  workflowLabel: string
  videoTitle: string | null
  videoId: string | null
  /** Publish tasks only: the target platform (drives the brand icon). */
  platform: Platform | null
  /** Publish tasks only: the clip being published. */
  clipId: string | null
  currentStepIndex: number
  currentStepLabel: string
  totalSteps: number
  steps: PipelineStep[]
  elapsedSec: number
  etaSec: number | null
  progress: number // 0..1 — smart blend of step + time
  isEncoding: boolean
  isStuck: boolean
}

export type RunOutcome = 'success' | 'error' | 'running' | 'other'

/** A recent execution for the activity feed. */
export type RecentRun = {
  executionId: string
  kind: TaskKind
  workflowLabel: string
  outcome: RunOutcome
  startedAt: string | null
  durationSec: number | null
  errorMessage: string | null
  /** Publish runs only — lets the feed show the platform + link the clip. */
  platform: Platform | null
  clipId: string | null
  /** A short human title for the feed row (video title, clip caption, …). */
  title: string | null
}

export type PipelineCounts = {
  clipsToday: number
  draftsPending: number
  clipsTotal: number
}

export type PipelineSnapshot = {
  serverState: ServerState
  message: string
  activeCount: number
  queuedCount: number
  active: ActivePipeline[]
  recent: RecentRun[]
  counts: PipelineCounts
  avgDurationSec: number | null
  generatedAt: string
}
