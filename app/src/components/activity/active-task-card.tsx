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
    <div className="mt-2 max-h-40 space-y-0.5 overflow-y-auto pe-1">
      {pipeline.steps.map((step) => {
        const isActive = step.state === 'active'
        const isDone = step.state === 'done'
        return (
          <div
            key={step.index}
            className={cn(
              'flex items-center gap-2 rounded-md px-1.5 py-1 text-[11px]',
              isActive && 'bg-brand-soft',
            )}
          >
            <span
              className={cn(
                'flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
                isDone && 'bg-success/15 text-success',
                isActive && 'bg-brand text-white',
                step.state === 'pending' && 'border border-border text-transparent',
              )}
            >
              {isDone ? (
                <Check className="h-2.5 w-2.5" />
              ) : isActive ? (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              ) : null}
            </span>
            <span
              className={cn(
                'truncate',
                isActive ? 'font-semibold text-fg' : isDone ? 'text-muted' : 'text-muted/70',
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

function ProgressBar({ pipeline }: { pipeline: ActivePipeline }): ReactElement {
  const pct = Math.round(Math.min(1, Math.max(0, pipeline.progress)) * 100)
  return (
    <div className="relative h-2 overflow-hidden rounded-full bg-border/70">
      <motion.div
        className={cn('h-full rounded-full', pipeline.isStuck ? 'bg-warning' : 'bg-brand')}
        initial={false}
        animate={{ width: `${pct}%` }}
        transition={{ duration: 0.6, ease: EASE_OUT }}
      />
      {/* A moving sheen makes encoding read as "working" even while % sits still. */}
      {pipeline.isEncoding && !pipeline.isStuck && (
        <motion.div
          className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent"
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
    <div className="card card-static rounded-xl p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
              kindAccent(pipeline.kind),
            )}
          >
            <TaskIcon kind={pipeline.kind} platform={pipeline.platform} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-fg">{title}</p>
            <p
              className="truncate text-[11px] text-muted"
              title={pipeline.videoTitle ?? undefined}
            >
              {pipeline.videoTitle ?? 'جارٍ تحديد الفيديو…'}
            </p>
          </div>
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-muted">
          <Num>{hms(pipeline.elapsedSec)}</Num>
        </span>
      </div>

      <div className="mt-2.5">
        <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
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

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
          <span className="inline-flex shrink-0 items-center gap-1">
            <Clock className="h-3 w-3" /> متبقّي {eta.num && <Num>{eta.num}</Num>} {eta.text}
          </span>
          {/* The explicit percentage the owner asked for ("كام في المية"). */}
          <span
            className={cn(
              'shrink-0 text-[11px] font-bold',
              pipeline.isStuck ? 'text-warning' : 'text-brand',
            )}
          >
            <Num>{pctText(pipeline.progress)}</Num>
          </span>
        </div>

        {pipeline.isStuck && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warning/10 px-2 py-1.5 text-[10px] font-medium text-warning">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
            <span>واخدة وقت أطول من المعتاد — يمكن تكون علّقت. راجع n8n لو فضلت كده.</span>
          </p>
        )}
      </div>

      <StepList pipeline={pipeline} />
    </div>
  )
}
