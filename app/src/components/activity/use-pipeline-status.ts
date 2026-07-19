'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PipelineSnapshot } from '@/lib/pipeline-status/types'

/**
 * Polls `GET /api/pipeline/status` at a cadence that follows what is happening:
 * fast while a task is in flight (so a failure or a finish shows up almost the
 * moment it happens), relaxed when the panel is merely open, slow when idle.
 */
const POLL_ACTIVE_MS = 2500
const POLL_OPEN_MS = 4000
const POLL_IDLE_MS = 15000
const FETCH_TIMEOUT_MS = 12000

export type PipelineStatus = {
  snap: PipelineSnapshot | null
  error: string | null
  loading: boolean
  busy: boolean
  updatedAt: number | null
  reload: () => void
}

export function usePipelineStatus(open: boolean): PipelineStatus {
  const [snap, setSnap] = useState<PipelineSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true) // first paint only
  const [busy, setBusy] = useState(false) // any in-flight fetch (spinner)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const inFlight = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const router = useRouter()
  // Execution ids seen active on the previous poll — null until the first
  // snapshot so a task already finished at mount doesn't trigger a refresh.
  const prevActiveIds = useRef<Set<string> | null>(null)

  const load = useCallback(async (): Promise<void> => {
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
        const next = body as PipelineSnapshot
        // WHY: the pipeline page is server-rendered — when n8n finishes a job in
        // the background, nothing re-renders it, so a clip sat on «جارٍ الرفع»
        // (and its stale yellow badge) until a manual reload. This poll is the
        // one place that reliably notices a task leaving the active set, so it
        // refreshes the route's server components the moment that happens.
        const nextIds = new Set((next.active ?? []).map((a) => a.executionId))
        const prev = prevActiveIds.current
        if (prev && [...prev].some((id) => !nextIds.has(id))) router.refresh()
        prevActiveIds.current = nextIds
        setSnap(next)
        setError(null)
      }
      setUpdatedAt(Date.now())
    } catch (e) {
      // A cleanup-abort (unmount) is silent; a timeout is a real error.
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
  }, [router])

  // The cadence lives in a ref, and the loop re-times itself on each tick. Were
  // it an effect dependency instead, every speed-up/slow-down would tear down
  // the loop and fire an extra fetch on the spot.
  const pollMsRef = useRef(POLL_IDLE_MS)
  const hasActive = (snap?.activeCount ?? 0) > 0
  pollMsRef.current = hasActive ? POLL_ACTIVE_MS : open ? POLL_OPEN_MS : POLL_IDLE_MS

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const clear = (): void => {
      if (timer != null) {
        clearTimeout(timer)
        timer = null
      }
    }
    const schedule = (): void => {
      clear()
      // A hidden tab must not keep polling the server.
      if (stopped || document.visibilityState === 'hidden') return
      timer = setTimeout(() => void run(), pollMsRef.current)
    }
    const run = async (): Promise<void> => {
      await load()
      schedule()
    }

    void run()

    // One immediate load on return catches the UI up before the cadence resumes.
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') clear()
      else void run()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      stopped = true
      clear()
      document.removeEventListener('visibilitychange', onVisibility)
      abortRef.current?.abort()
    }
  }, [load])

  // Opening the panel should feel instant rather than wait out the current tick.
  useEffect(() => {
    if (open) void load()
  }, [open, load])

  return { snap, error, loading, busy, updatedAt, reload: () => void load() }
}
