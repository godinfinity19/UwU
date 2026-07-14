'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  AlertTriangle,
  Check,
  Clock,
  Film,
  Loader2,
  PlugZap,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { cairoTime } from '@/lib/time/zones'
import type {
  ActivePipeline,
  PipelineSnapshot,
  RecentRun,
  ServerState,
} from '@/lib/pipeline-status/types'

const POLL_OPEN_MS = 4000
const POLL_CLOSED_MS = 15000

// ── formatting helpers (numbers render LTR inside the RTL shell) ─────────────
const Num = ({ children }: { children: React.ReactNode }) => <span className="ltr">{children}</span>

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

function etaText(sec: number | null): string {
  if (sec == null) return '—'
  if (sec < 60) return 'أقل من دقيقة'
  return `~${Math.round(sec / 60)} دقيقة`
}

function durText(sec: number | null): string {
  if (sec == null) return '—'
  if (sec < 60) return `${sec}ث`
  return `${Math.floor(sec / 60)}د ${sec % 60}ث`
}

// All event times render in Cairo time (the product's home zone), not the
// machine's local zone — consistent wherever the dashboard is opened from.
function clockText(iso: string | null): string {
  if (!iso) return '—'
  return cairoTime(iso)
}

// ── live-status polling hook ────────────────────────────────────────────────
const FETCH_TIMEOUT_MS = 12000

function usePipelineStatus(open: boolean) {
  const [snap, setSnap] = useState<PipelineSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true) // first paint only
  const [busy, setBusy] = useState(false) // any in-flight fetch (spinner)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const inFlight = useRef(false)
  const abortRef = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    // A bounded timeout guarantees the request always settles — otherwise a hung
    // connection would wedge `inFlight` and silently freeze polling + refresh.
    const controller = new AbortController()
    abortRef.current = controller
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, FETCH_TIMEOUT_MS)
    try {
      const res = await fetch('/api/pipeline/status', { cache: 'no-store', signal: controller.signal })
      // Read as text + parse defensively so a non-JSON error page (proxy 502/504)
      // isn't misreported as a transport failure.
      const text = await res.text()
      let body: unknown = null
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        /* non-JSON error body */
      }
      if (!res.ok) {
        const msg = (body as { error?: string } | null)?.error
        setError(msg || `تعذّر جلب الحالة (${res.status}).`)
      } else {
        setSnap(body as PipelineSnapshot)
        setError(null)
      }
      setUpdatedAt(Date.now())
    } catch (e) {
      // A cleanup-abort (open toggled / unmount) is silent; a timeout is a real error.
      if ((e as Error)?.name === 'AbortError') {
        if (timedOut) setError('انتهت مهلة الاتصال بالخادم.')
      } else {
        setError('تعذّر الاتصال بالخادم.')
      }
    } finally {
      clearTimeout(timer)
      setLoading(false)
      setBusy(false)
      inFlight.current = false
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    const intervalMs = open ? POLL_OPEN_MS : POLL_CLOSED_MS
    let intervalId: ReturnType<typeof setInterval> | null = null
    const startPolling = () => {
      if (intervalId == null) intervalId = setInterval(load, intervalMs)
    }
    const stopPolling = () => {
      if (intervalId != null) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    load()
    if (document.visibilityState !== 'hidden') startPolling()

    // A hidden tab must not keep polling the server; one immediate load on
    // return catches the UI up before the interval cadence resumes.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopPolling()
      } else {
        load()
        startPolling()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      stopPolling()
      document.removeEventListener('visibilitychange', onVisibility)
      abortRef.current?.abort()
    }
  }, [open, load])

  return { snap, error, loading, busy, updatedAt, reload: load }
}

// ── tone: how each server state paints the header pill ──────────────────────
type Tone = { button: string; dot: string; pulse: boolean; spin: boolean; Icon: typeof Activity }

function toneFor(state: ServerState | 'loading'): Tone {
  switch (state) {
    case 'running':
      return { button: 'border-brand/30 bg-brand-soft text-brand', dot: 'bg-brand', pulse: true, spin: true, Icon: Loader2 }
    case 'stuck':
      return { button: 'border-warning/30 bg-warning/10 text-warning', dot: 'bg-warning', pulse: true, spin: false, Icon: AlertTriangle }
    case 'error':
      return { button: 'border-danger/30 bg-danger/10 text-danger', dot: 'bg-danger', pulse: false, spin: false, Icon: AlertTriangle }
    case 'disconnected':
      return { button: 'border-border bg-surface text-muted', dot: 'bg-muted', pulse: false, spin: false, Icon: PlugZap }
    case 'loading':
      return { button: 'border-border bg-surface text-muted', dot: 'bg-muted', pulse: false, spin: true, Icon: Loader2 }
    default:
      return { button: 'border-border bg-surface text-muted', dot: 'bg-success', pulse: false, spin: false, Icon: Activity }
  }
}

// ── subcomponents ───────────────────────────────────────────────────────────
function StatChip({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex-1 rounded-lg border border-border bg-bg/60 px-2 py-1.5 text-center">
      <p className="text-base font-bold leading-none text-fg">
        <Num>{value}</Num>
      </p>
      <p className="mt-1 text-[10px] text-muted">{label}</p>
    </div>
  )
}

function StepList({ pipeline }: { pipeline: ActivePipeline }) {
  return (
    <div className="mt-2 max-h-44 space-y-0.5 overflow-y-auto pe-1">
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
            <span className={cn('truncate', isActive ? 'font-semibold text-fg' : isDone ? 'text-muted' : 'text-muted/70')}>
              {step.label}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function ActiveCard({ pipeline }: { pipeline: ActivePipeline }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
            <Film className="h-3 w-3" /> {pipeline.workflowLabel}
          </span>
          <p className="mt-1 truncate text-xs font-medium text-fg" title={pipeline.videoTitle ?? undefined}>
            {pipeline.videoTitle ?? 'جارٍ تحديد الفيديو…'}
          </p>
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-muted">
          <Num>{mmss(pipeline.elapsedSec)}</Num>
        </span>
      </div>

      {/* current step + progress bar */}
      <div className="mt-2">
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-fg">
            {pipeline.isEncoding && <Zap className="h-3 w-3 text-brand" />}
            {pipeline.currentStepLabel}
          </span>
          <span className="text-muted">
            {pipeline.currentStepIndex >= 0 ? (
              <>
                الخطوة <Num>{pipeline.currentStepIndex + 1}</Num>/<Num>{pipeline.totalSteps}</Num>
              </>
            ) : (
              'جارٍ التحديد…'
            )}
          </span>
        </div>
        <div className="relative h-2 overflow-hidden rounded-full bg-border/70">
          <motion.div
            className={cn('h-full rounded-full', pipeline.isStuck ? 'bg-warning' : 'bg-brand')}
            initial={false}
            animate={{ width: `${Math.round(pipeline.progress * 100)}%` }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
          {pipeline.isEncoding && (
            <motion.div
              className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/50 to-transparent"
              animate={{ x: ['-100%', '400%'] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
            />
          )}
        </div>
        <div className="mt-1 flex items-center justify-between text-[10px] text-muted">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" /> متبقّي {etaText(pipeline.etaSec)}
          </span>
          {pipeline.isStuck && <span className="font-semibold text-warning">وقت أطول من المعتاد</span>}
        </div>
      </div>

      <StepList pipeline={pipeline} />
    </div>
  )
}

function LogRow({ run }: { run: RecentRun }) {
  const dot =
    run.outcome === 'success'
      ? 'bg-success'
      : run.outcome === 'error'
        ? 'bg-danger'
        : run.outcome === 'running'
          ? 'bg-brand animate-pulse'
          : 'bg-muted'
  return (
    <div className="flex items-start gap-2 py-1.5">
      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', dot)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-medium text-fg">{run.workflowLabel}</span>
          <span className="shrink-0 text-muted">
            <Num>{clockText(run.startedAt)}</Num>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
          <span>
            {run.outcome === 'success'
              ? 'اكتملت'
              : run.outcome === 'error'
                ? 'فشلت'
                : run.outcome === 'running'
                  ? 'شغّالة'
                  : '—'}
          </span>
          <span>
            المدة <Num>{durText(run.durationSec)}</Num>
          </span>
        </div>
        {run.errorMessage && (
          <p className="mt-0.5 line-clamp-2 rounded bg-danger/10 px-1.5 py-1 text-[10px] text-danger">
            {run.errorMessage}
          </p>
        )}
      </div>
    </div>
  )
}

// ── main component ──────────────────────────────────────────────────────────
export function ProgressButton() {
  const [open, setOpen] = useState(false)
  const { snap, error, loading, busy, updatedAt, reload } = usePipelineStatus(open)
  const containerRef = useRef<HTMLDivElement>(null)

  // close on outside click / Escape
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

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
        aria-label="حالة الإنتاج"
        aria-expanded={open}
      >
        <tone.Icon className={cn('h-[18px] w-[18px]', tone.spin && 'animate-spin')} />
        <span className="hidden sm:inline">التقدّم</span>
        {activeCount > 0 && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
            <Num>{activeCount}</Num>
          </span>
        )}
        <span className={cn('h-2 w-2 rounded-full', tone.dot, tone.pulse && 'animate-pulse')} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute end-0 top-[calc(100%+8px)] z-50 w-[360px] max-w-[92vw] overflow-hidden rounded-card border border-border bg-card shadow-pop"
          >
            {/* header */}
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <p className="text-sm font-bold text-fg">حالة الإنتاج</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => reload()}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-bg hover:text-fg"
                  title="تحديث"
                >
                  <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-bg hover:text-fg"
                  title="إغلاق"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-3">
              {/* state banner */}
              <div
                className={cn(
                  'mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium',
                  state === 'running' && 'bg-brand-soft text-brand',
                  state === 'stuck' && 'bg-warning/10 text-warning',
                  state === 'error' && 'bg-danger/10 text-danger',
                  (state === 'idle' || state === 'loading') && 'bg-bg text-muted',
                  state === 'disconnected' && 'bg-bg text-muted',
                )}
              >
                <tone.Icon className={cn('h-4 w-4 shrink-0', tone.spin && 'animate-spin')} />
                <span>{error ?? snap?.message ?? 'جارٍ التحميل…'}</span>
              </div>

              {/* active pipelines */}
              {snap && snap.active.length > 0 && (
                <div className="mb-3 space-y-2">
                  {snap.active.map((p) => (
                    <ActiveCard key={p.executionId} pipeline={p} />
                  ))}
                  {snap.queuedCount > 0 && (
                    <p className="text-center text-[11px] text-muted">
                      + <Num>{snap.queuedCount}</Num> في الطابور
                    </p>
                  )}
                </div>
              )}

              {/* counts */}
              {snap && (
                <div className="mb-3 flex gap-2">
                  <StatChip label="مقاطع اليوم" value={snap.counts.clipsToday} />
                  <StatChip label="بانتظار المراجعة" value={snap.counts.draftsPending} />
                  <StatChip label="إجمالي المقاطع" value={snap.counts.clipsTotal} />
                </div>
              )}

              {/* full activity log (scrollable, Cairo time) */}
              {snap && snap.recent.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-muted">سجل العمليات (توقيت القاهرة)</p>
                    <span className="text-[10px] text-muted">
                      <Num>{snap.recent.length}</Num> عملية
                    </span>
                  </div>
                  <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border px-2">
                    {snap.recent.map((run) => (
                      <LogRow key={run.executionId} run={run} />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* footer */}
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
