'use client'

import type { ReactElement } from 'react'
import { cn } from '@/lib/utils'
import type { RecentRun } from '@/lib/pipeline-status/types'
import { Num, clockText, durText } from './format'
import { TaskIcon, kindAccent, taskTitle } from './task-visuals'

function outcomeText(run: RecentRun): string {
  switch (run.outcome) {
    case 'success':
      return 'اكتملت'
    case 'error':
      return 'فشلت'
    case 'running':
      return 'شغّالة'
    default:
      return '—'
  }
}

/** Outcome reads as a small vivid dot pinned to the task's icon well. */
function outcomeDot(run: RecentRun): string {
  switch (run.outcome) {
    case 'success':
      return 'bg-success-fill'
    case 'error':
      return 'bg-danger-fill'
    case 'running':
      return 'bg-brand animate-pulse'
    default:
      return 'bg-muted'
  }
}

/** One past run: what it was, how it ended, when, and why if it broke. */
export function ActivityRow({ run }: { run: RecentRun }): ReactElement {
  return (
    <div className="flex items-start gap-2 py-2.5">
      <span
        className={cn(
          'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
          kindAccent(run.kind),
        )}
      >
        <TaskIcon kind={run.kind} platform={run.platform} className="h-3 w-3" />
        <span
          className={cn(
            // `ring-bg` (not a hardcoded black) so the dot stays cleanly
            // separated from the tile in both the light and dark themes.
            'absolute -bottom-0.5 -end-0.5 h-2 w-2 rounded-full ring-2 ring-bg',
            outcomeDot(run),
          )}
        />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="truncate font-semibold text-fg">{taskTitle(run)}</span>
          <span className="shrink-0 text-muted">
            <Num>{clockText(run.startedAt)}</Num>
          </span>
        </div>

        {run.title && (
          <p className="truncate text-2xs text-muted" title={run.title}>
            {run.title}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 text-2xs text-muted">
          <span
            className={cn(
              run.outcome === 'error' && 'font-semibold text-danger',
              run.outcome === 'success' && 'text-success',
            )}
          >
            {outcomeText(run)}
          </span>
          <span className="shrink-0">
            المدة <Num>{durText(run.durationSec)}</Num>
          </span>
        </div>

        {/* n8n's real message, inline — the owner must never be left guessing.
            A faint danger wash behind the hairline; the text keeps the AA-safe
            danger tone rather than sitting on a saturated fill. */}
        {run.errorMessage && (
          <p className="mt-1 line-clamp-3 rounded-md border border-danger/40 bg-danger-fill/10 px-2 py-1 text-2xs leading-relaxed text-danger">
            {run.errorMessage}
          </p>
        )}
      </div>
    </div>
  )
}

export function ActivityFeed({ runs }: { runs: RecentRun[] }): ReactElement {
  return (
    <div className="max-h-64 divide-y divide-border/40 overflow-y-auto rounded-xl border border-border/50 bg-white/[0.03] px-3">
      {runs.map((run) => (
        <ActivityRow key={run.executionId} run={run} />
      ))}
    </div>
  )
}
