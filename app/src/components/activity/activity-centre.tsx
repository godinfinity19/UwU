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
  /** Trigger chrome. A live run earns the info gradient; the quieter states
   *  stay on glass and tint only the glyph + text. */
  button: string
  /** The status banner inside the panel — gradient when running, otherwise a
   *  faint wash of its own status colour behind a hairline. */
  banner: string
  /** The "N running" counter pill, tuned to read on top of `button`. */
  badge: string
  dot: string
  pulse: boolean
  spin: boolean
  Icon: typeof Activity
}

const NEUTRAL_CHROME = 'border-border/60 input-glass'
const NEUTRAL_BADGE = 'border border-brand/60 bg-brand-soft text-brand-dark'

function toneFor(state: ServerState | 'loading'): Tone {
  switch (state) {
    case 'running':
      return {
        button: 'bg-gradient-info border-transparent text-white shadow-glow',
        banner: 'bg-gradient-info text-white',
        badge: 'border border-white/40 bg-white/20 text-white',
        dot: 'bg-white',
        pulse: true,
        spin: true,
        Icon: Loader2,
      }
    case 'stuck':
      return {
        button: `${NEUTRAL_CHROME} text-warning`,
        banner: 'border border-warning/40 bg-warning-fill/10 text-warning',
        badge: NEUTRAL_BADGE,
        dot: 'bg-warning-fill',
        pulse: true,
        spin: false,
        Icon: AlertTriangle,
      }
    case 'error':
      return {
        button: `${NEUTRAL_CHROME} text-danger`,
        banner: 'border border-danger/40 bg-danger-fill/10 text-danger',
        badge: NEUTRAL_BADGE,
        dot: 'bg-danger-fill',
        pulse: false,
        spin: false,
        Icon: AlertTriangle,
      }
    case 'disconnected':
      return {
        button: `${NEUTRAL_CHROME} text-muted`,
        banner: 'input-glass text-muted',
        badge: NEUTRAL_BADGE,
        dot: 'bg-muted',
        pulse: false,
        spin: false,
        Icon: PlugZap,
      }
    case 'loading':
      return {
        button: `${NEUTRAL_CHROME} text-muted`,
        banner: 'input-glass text-muted',
        badge: NEUTRAL_BADGE,
        dot: 'bg-muted',
        pulse: false,
        spin: true,
        Icon: Loader2,
      }
    default:
      return {
        button: `${NEUTRAL_CHROME} text-muted`,
        banner: 'input-glass text-muted',
        badge: NEUTRAL_BADGE,
        dot: 'bg-success-fill',
        pulse: false,
        spin: false,
        Icon: Bell,
      }
  }
}

/** A counter well: glass tile + the system's glowing radial hairline. */
function StatChip({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <div className="ring-gradient input-glass flex-1 rounded-xl px-2 py-2.5 text-center">
      <p className="font-display text-lg font-bold leading-none text-fg">
        <Num>{value}</Num>
      </p>
      <p className="mt-1.5 text-2xs text-muted">{label}</p>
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
          'rounded-pill relative inline-flex min-h-[44px] items-center gap-2 border px-4 text-sm font-bold transition-all',
          tone.button,
        )}
        aria-label={`مركز الإشعارات${activeCount > 0 ? ` — ${activeCount} قيد التنفيذ` : ''}`}
        aria-expanded={open}
      >
        <tone.Icon className={cn('h-4 w-4', tone.spin && 'animate-spin')} />
        <span className="hidden sm:inline">النشاط</span>
        {activeCount > 0 && (
          <span
            className={cn(
              'flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-2xs font-bold',
              tone.badge,
            )}
          >
            <Num>{activeCount}</Num>
          </span>
        )}
        <span className={cn('h-2 w-2 rounded-full', tone.dot, tone.pulse && 'animate-pulse')} />
        {/* Unseen failures outrank the tone dot — they must be noticed, so this
            one pill is allowed the vivid danger fill. `ring-bg` cuts it away
            from whatever chrome the trigger is wearing. */}
        {unseenErrors > 0 && !open && (
          <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-fill px-1 text-2xs font-bold text-white ring-2 ring-bg">
            <Num>{unseenErrors}</Num>
          </span>
        )}
      </button>

      <ActivityToasts toasts={toasts} onDismiss={dismiss} />

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            // `start-0` (not `end-0`) anchors the panel to the trigger's inline
            // start: the trigger sits in the header's start group, so growing
            // toward the inline end is the only direction with room in RTL.
            className="overlay-glass absolute start-0 top-[calc(100%+8px)] z-50 w-[380px] max-w-[92vw] overflow-hidden rounded-card"
          >
            <div className="flex items-center justify-between border-b border-border/40 px-4 py-3">
              <p className="text-sm font-bold text-fg">مركز الإشعارات</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={reload}
                  className="flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-fg"
                  title="تحديث"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-fg"
                  title="إغلاق"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-4">
              <div
                className={cn(
                  'mb-4 flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold',
                  tone.banner,
                )}
              >
                <tone.Icon className={cn('h-4 w-4 shrink-0', tone.spin && 'animate-spin')} />
                <span className="min-w-0">{error ?? snap?.message ?? 'جارٍ التحميل…'}</span>
              </div>

              {snap && snap.active.length > 0 && (
                <div className="mb-4 space-y-2">
                  {snap.active.map((p) => (
                    <ActiveTaskCard key={p.executionId} pipeline={p} />
                  ))}
                  {snap.queuedCount > 0 && (
                    <p className="text-center text-xs text-muted">
                      + <Num>{snap.queuedCount}</Num> في الطابور
                    </p>
                  )}
                </div>
              )}

              {snap && (
                <div className="mb-4 flex gap-2">
                  <StatChip label="مقاطع اليوم" value={snap.counts.clipsToday} />
                  <StatChip label="بانتظار المراجعة" value={snap.counts.draftsPending} />
                  <StatChip label="إجمالي المقاطع" value={snap.counts.clipsTotal} />
                </div>
              )}

              {snap && snap.recent.length > 0 ? (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-bold text-muted">سجل النشاط (توقيت القاهرة)</p>
                    <span className="text-2xs text-muted">
                      <Num>{snap.recent.length}</Num> عملية
                    </span>
                  </div>
                  <ActivityFeed runs={snap.recent} />
                </div>
              ) : (
                snap &&
                snap.active.length === 0 && (
                  <p className="py-8 text-center text-sm text-muted">لسه مفيش عمليات.</p>
                )
              )}
            </div>

            <div className="border-t border-border/40 px-4 py-2 text-center text-2xs text-muted">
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
