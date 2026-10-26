import { encodeEngineError } from './errors'
import type { EngineProbe, EngineResult } from './port'

/** The columns a probe writes on `engine_connections`. */
export type ProbeRecord = {
  status: 'connected' | 'error'
  last_tested_at: string
  /** the error itself, not a sentence: the card words it in the reader's language (`lib/engines/errors.ts`) */
  last_error: string | null
  workflow_count: number | null
}

/**
 * What a probe wrote down: the same columns for a connect, a re-test and the
 * minute's health check (ADR-091), so the card reads one shape whoever probed.
 */
export function probeRecord(
  probe: EngineResult<EngineProbe>,
  fallbackCount: number | null,
  at: Date = new Date(),
): ProbeRecord {
  return {
    status: probe.ok ? 'connected' : 'error',
    last_tested_at: at.toISOString(),
    last_error: probe.ok ? null : encodeEngineError(probe.error),
    workflow_count: probe.ok ? probe.value.workflowCount : fallbackCount,
  }
}
