import 'server-only'

import { reportServerTrouble } from '@/lib/observability/server'

import { editorLogLine, type EditorError } from './port'

/** The kinds that pass, or that are the provider's own policy about one clip; the rest are ours to fix. */
const PASSING: ReadonlySet<EditorError['kind']> = new Set<EditorError['kind']>(['limit', 'unavailable', 'blocked'])

/**
 * The seat did not answer, `line` saying what was asked of it (ADR-203). One key of ours sits in it for everyone
 * (ADR-150), so a refusal is one issue whatever was being written, and whoever asked goes on without the writer.
 */
export function tellWriterRefused(line: string, error: EditorError): void {
  reportServerTrouble('writer.refused', `${line}: ${editorLogLine(error)}`, PASSING.has(error.kind) ? 'warning' : 'error', { kind: error.kind })
}
