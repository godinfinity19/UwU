/**
 * The client-facing pipeline status snapshot — the typed contract returned by
 * `GET /api/pipeline/status` and rendered by the header Progress button. Kept
 * framework-free so both the service and the UI depend on the shape, not on n8n.
 */

/** Overall health of the pipeline, in precedence order of what the user cares about. */
export type ServerState =
  | 'running' // at least one pipeline is actively working
  | 'stuck' // a run has been going far longer than usual — likely hung
  | 'error' // the most recent run failed
  | 'idle' // n8n reachable, nothing running
  | 'disconnected' // n8n not configured or unreachable right now

export type StepState = 'done' | 'active' | 'pending'

export type PipelineStep = {
  index: number
  label: string
  state: StepState
}

/** One in-flight pipeline run, with its precise current step and time estimate. */
export type ActivePipeline = {
  executionId: string
  workflowLabel: string
  videoTitle: string | null
  videoId: string | null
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

/** A recent execution for the activity log. */
export type RecentRun = {
  executionId: string
  workflowLabel: string
  outcome: RunOutcome
  startedAt: string | null
  durationSec: number | null
  errorMessage: string | null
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
