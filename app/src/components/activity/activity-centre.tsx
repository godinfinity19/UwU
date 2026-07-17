'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Activity, AlertTriangle, Bell, Loader2, PlugZap, RefreshCw, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { cairoTime } from '@/lib/time/zones'
import type { ServerState } from '@/lib/pipeline-status/types'
import { ActiveTaskCard } from './active-task-card'
import { ActivityFeed } from './activity-feed'
import { ActivityToasts } from './activity-toasts'
import { Num } from './format'
import { usePipelineStatus } from './use-pipeline-status'
import { useRunAnnouncements } from './use-run-announcements'

const EASE_OUT = [0.22, 1, 0.36, 1] as const

type Tone = {
  button: string
  dot: string
  pulse: boolean
  spin: boolean
  Icon: typeof Activity
}

function toneFor(state: ServerState | 'loading'): Tone {
  switch (state) {
    case 'running':
      return { button: 'border-brand/30 bg-brand-soft text-brand', dot: 'bg-brand', pulse: true, spin: true, Icon: Loader2 }
    case 'stuck':
      return { button: 'border-warning/30 bg-warning/10 text-warning', dot: 'bg-warning', pulse: true, spin: false, Icon: AlertTriangle }
    case 'error':
      return { button: 'border-danger/30 bg-danger/10 text-danger', dot: 'bg-danger', pulse: false, spin: false, Icon: AlertTriangle }
    case 'disconnected':
      return { button: 'border-border input-glass text-muted', dot: 'bg-muted', pulse: false, spin: false, Icon: PlugZap }
    case 'loading':
      return { button: 'border-border input-glass text-muted', dot: 'bg-muted', pulse: false, spin: true, Icon: Loader2 }
    default:
      return { button: 'border-border input-glass text-muted', dot: 'bg-success', pulse: false, spin: false, Icon: Bell }
  }
}

function StatChip({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <div className="input-glass flex-1 rounded-lg px-2 py-1.5 text-center">
      <p className="text-base font-bold leading-none text-fg">
        <Num>{value}</Num>
      </p>
      <p className="mt-1 text-[10px] text-muted">{label}</p>
    </div>
  )
}

/**
 * The header notification centre: every task the unified n8n workflow runs —
 * clip jobs, resolver runs and publishes — with live progress, an ETA, and
 * instant success/failure announcements.
 */
export function ActivityCentre(): ReactElement {
  const [open, setOpen] = useState(false)
  const { snap, error, loading, busy, updatedAt, reload } = usePipelineStatus(open)
  const { toasts, dismiss, unseenErrors, markErrorsSeen } = useRunAnnouncements(snap)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Reading the panel is what "sees" the failures — clear the badge then.
  useEffect(() => {
    if (open) markErrorsSeen()
  }, [open, markErrorsSeen])

  // A failed poll must win over a stale snapshot so a down server never keeps a
  // healthy tone (or shows green 'idle' on first failure).
  const state: ServerState | 'loading' = error
    ? 'disconnected'
    : snap
      ? snap.serverState
      : loading
        ? 'loading'
        : 'idle'
  const tone = toneFor(state)
  const activeCount = snap?.activeCount ?? 0

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'relative inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
          tone.button,
        )}
        aria-label={`مركز الإشعارات${activeCount > 0 ? ` — ${activeCount} قيد التنفيذ` : ''}`}
        aria-expanded={open}
      >
        <tone.Icon className={cn('h-[18px] w-[18px]', tone.spin && 'animate-spin')} />
        <span className="hidden sm:inline">النشاط</span>
        {activeCount > 0 && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
            <Num>{activeCount}</Num>
          </span>
        )}
        <span className={cn('h-2 w-2 rounded-full', tone.dot, tone.pulse && 'animate-pulse')} />
        {/* Unseen failures outrank the tone dot — they must be noticed. */}
        {unseenErrors > 0 && !open && (
          <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold text-white ring-2 ring-bg">
            <Num>{unseenErrors}</Num>
          </span>
        )}
      </button>

      <ActivityToasts toasts={toasts} onDismiss={dismiss} />

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            // `start-0` (not `end-0`) anchors the panel to the trigger's inline
            // start: the trigger sits in the header's start group, so growing
            // toward the inline end is the only direction with room in RTL.
            className="overlay-glass absolute start-0 top-[calc(100%+8px)] z-50 w-[380px] max-w-[92vw] overflow-hidden rounded-card shadow-pop"
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <p className="text-sm font-bold text-fg">مركز الإشعارات</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={reload}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-white/5 hover:text-fg"
                  title="تحديث"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-white/5 hover:text-fg"
                  title="إغلاق"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-3">
              <div
                className={cn(
                  'mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium',
                  state === 'running' && 'bg-brand-soft text-brand',
                  state === 'stuck' && 'bg-warning/10 text-warning',
                  state === 'error' && 'bg-danger/10 text-danger',
                  (state === 'idle' || state === 'loading' || state === 'disconnected') &&
                    'input-glass text-muted',
                )}
              >
                <tone.Icon className={cn('h-4 w-4 shrink-0', tone.spin && 'animate-spin')} />
                <span className="min-w-0">{error ?? snap?.message ?? 'جارٍ التحميل…'}</span>
              </div>

              {snap && snap.active.length > 0 && (
                <div className="mb-3 space-y-2">
                  {snap.active.map((p) => (
                    <ActiveTaskCard key={p.executionId} pipeline={p} />
                  ))}
                  {snap.queuedCount > 0 && (
                    <p className="text-center text-[11px] text-muted">
                      + <Num>{snap.queuedCount}</Num> في الطابور
                    </p>
                  )}
                </div>
              )}

              {snap && (
                <div className="mb-3 flex gap-2">
                  <StatChip label="مقاطع اليوم" value={snap.counts.clipsToday} />
                  <StatChip label="بانتظار المراجعة" value={snap.counts.draftsPending} />
                  <StatChip label="إجمالي المقاطع" value={snap.counts.clipsTotal} />
                </div>
              )}

              {snap && snap.recent.length > 0 ? (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-muted">سجل النشاط (توقيت القاهرة)</p>
                    <span className="text-[10px] text-muted">
                      <Num>{snap.recent.length}</Num> عملية
                    </span>
                  </div>
                  <ActivityFeed runs={snap.recent} />
                </div>
              ) : (
                snap &&
                snap.active.length === 0 && (
                  <p className="py-6 text-center text-[11px] text-muted">لسه مفيش عمليات.</p>
                )
              )}
            </div>

            <div className="border-t border-border px-4 py-1.5 text-center text-[10px] text-muted">
              آخر تحديث: <Num>{updatedAt ? cairoTime(updatedAt) : '—'}</Num>
              {snap?.avgDurationSec != null && (
                <>
                  {' · '}متوسط العملية <Num>{Math.round(snap.avgDurationSec / 60)}</Num> د
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
