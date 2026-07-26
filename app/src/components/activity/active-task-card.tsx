'use client'

import type { ReactElement } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, Check, Clock, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ActivePipeline } from '@/lib/pipeline-status/types'
import { Num, etaParts, hms, pctText } from './format'
import { TaskIcon, kindAccent, taskTitle } from './task-visuals'

const EASE_OUT = [0.22, 1, 0.36, 1] as const

function StepList({ pipeline }: { pipeline: ActivePipeline }): ReactElement {
  return (
    <div className="mt-3 max-h-40 space-y-0.5 overflow-y-auto pe-1">
      {pipeline.steps.map((step) => {
        const isActive = step.state === 'active'
        const isDone = step.state === 'done'
        return (
          <div
            key={step.index}
            className={cn(
              'flex items-center gap-2 rounded-sm px-1.5 py-1 text-xs',
              isActive && 'bg-brand-soft',
            )}
          >
            <span
              className={cn(
                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
                isDone && 'text-success',
                isActive && 'bg-brand text-white',
                step.state === 'pending' && 'border border-border text-transparent',
              )}
            >
              {isDone ? (
                <Check className="h-3 w-3" />
              ) : isActive ? (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              ) : null}
            </span>
            <span
              className={cn(
                'truncate',
                isActive ? 'font-semibold text-fg' : 'text-muted',
              )}
            >
              {step.label}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Thin progress bar: hairline track, Action Blue fill (warning only if stuck). */
function ProgressBar({ pipeline }: { pipeline: ActivePipeline }): ReactElement {
  const pct = Math.round(Math.min(1, Math.max(0, pipeline.progress)) * 100)
  return (
    <div className="relative h-1 overflow-hidden rounded-full bg-border">
      <motion.div
        className={cn('h-full rounded-full', pipeline.isStuck ? 'bg-warning-fill' : 'bg-brand')}
        initial={false}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
      />
      {/* A moving sheen makes encoding read as "working" even while % sits still. */}
      {pipeline.isEncoding && !pipeline.isStuck && (
        <motion.div
          className="absolute inset-y-0 w-1/3 bg-white/40"
          animate={{ x: ['-100%', '400%'] }}
          transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
        />
      )}
    </div>
  )
}

/** One in-flight task: what it is, how far along, and how much longer. */
export function ActiveTaskCard({ pipeline }: { pipeline: ActivePipeline }): ReactElement {
  const eta = etaParts(pipeline.etaSec)
  const title = taskTitle(pipeline)

  return (
    <div className="card card-static p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-sm',
              kindAccent(pipeline.kind),
            )}
          >
            <TaskIcon kind={pipeline.kind} platform={pipeline.platform} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-fg">{title}</p>
            <p
              className="truncate text-xs text-muted"
              title={pipeline.videoTitle ?? undefined}
            >
              {pipeline.videoTitle ?? 'جارٍ تحديد الفيديو…'}
            </p>
          </div>
        </div>
        <span className="tnum shrink-0 text-xs font-semibold text-muted">
          <Num>{hms(pipeline.elapsedSec)}</Num>
        </span>
      </div>

      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1 font-semibold text-fg">
            {pipeline.isEncoding && <Zap className="h-3 w-3 shrink-0 text-brand" />}
            <span className="truncate">{pipeline.currentStepLabel}</span>
          </span>
          <span className="shrink-0 text-muted">
            {pipeline.currentStepIndex >= 0 ? (
              <>
                الخطوة <Num>{pipeline.currentStepIndex + 1}</Num>/<Num>{pipeline.totalSteps}</Num>
              </>
            ) : (
              'جارٍ التحديد…'
            )}
          </span>
        </div>

        <ProgressBar pipeline={pipeline} />

        <div className="mt-2 flex items-center justify-between gap-2 text-2xs text-muted">
          <span className="inline-flex shrink-0 items-center gap-1">
            <Clock className="h-3 w-3" /> متبقّي {eta.num && <Num>{eta.num}</Num>} {eta.text}
          </span>
          {/* The explicit percentage the owner asked for ("كام في المية"). */}
          <span
            className={cn(
              'shrink-0 text-xs font-semibold',
              pipeline.isStuck ? 'text-warning' : 'text-brand',
            )}
          >
            <Num>{pctText(pipeline.progress)}</Num>
          </span>
        </div>

        {/* Hairline, not a warning-tinted block: status colour never fills. */}
        {pipeline.isStuck && (
          <p className="mt-3 flex items-start gap-1.5 rounded-sm border border-warning/40 bg-card2 px-2 py-1.5 text-2xs font-semibold text-warning">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            <span>واخدة وقت أطول من المعتاد — يمكن تكون علّقت. راجع n8n لو فضلت كده.</span>
          </p>
        )}
      </div>

      <StepList pipeline={pipeline} />
    </div>
  )
}
