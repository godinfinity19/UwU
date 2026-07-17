'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PipelineSnapshot, RecentRun, RunOutcome } from '@/lib/pipeline-status/types'
import { platformLabel } from './task-visuals'

/**
 * Turns successive status snapshots into one-shot announcements.
 *
 * This is the fix for the bug the owner hit: n8n accepted a publish webhook with
 * a 200 and then failed at the TikTok node, and nothing ever told them. The
 * dashboard only ever knew the request was *received*. By diffing each snapshot
 * against the previous one we learn the moment a run reaches success/error and
 * can surface it — including n8n's real error text — whether or not the panel is
 * open.
 */

const SUCCESS_TOAST_MS = 6000
const EXPIRY_SWEEP_MS = 500
const MAX_TOASTS = 4

export type Announcement = {
  /** executionId + outcome: a run announces at most once per outcome. */
  key: string
  executionId: string
  tone: 'success' | 'error'
  title: string
  detail: string | null
  /** Successes fade on their own; errors stay until dismissed. */
  expiresAt: number | null
}

function successTitle(run: RecentRun): string {
  switch (run.kind) {
    case 'publish':
      return run.platform ? `تم الرفع على ${platformLabel(run.platform)} ✅` : 'تم رفع الفيديو ✅'
    case 'reels':
      return 'تم إنتاج المقاطع ✅'
    case 'resolver':
      return 'تم جلب أحدث فيديو ✅'
    default:
      return 'تمت العملية ✅'
  }
}

function errorTitle(run: RecentRun): string {
  switch (run.kind) {
    case 'publish':
      return run.platform ? `فشل النشر على ${platformLabel(run.platform)}` : 'فشل نشر المقطع'
    case 'reels':
      return 'فشل استخراج المقاطع'
    case 'resolver':
      return 'فشل جلب أحدث فيديو'
    default:
      return 'فشلت العملية'
  }
}

function toAnnouncement(run: RecentRun, now: number): Announcement | null {
  if (run.outcome === 'error') {
    return {
      key: `${run.executionId}:error`,
      executionId: run.executionId,
      tone: 'error',
      title: errorTitle(run),
      // Never swallow n8n's message — it is the only clue about what broke.
      detail: run.errorMessage ?? run.title ?? null,
      expiresAt: null,
    }
  }
  if (run.outcome === 'success') {
    return {
      key: `${run.executionId}:success`,
      executionId: run.executionId,
      tone: 'success',
      title: successTitle(run),
      detail: run.title,
      expiresAt: now + SUCCESS_TOAST_MS,
    }
  }
  return null
}

export type RunAnnouncements = {
  toasts: Announcement[]
  dismiss: (key: string) => void
  unseenErrors: number
  markErrorsSeen: () => void
}

export function useRunAnnouncements(snap: PipelineSnapshot | null): RunAnnouncements {
  const [toasts, setToasts] = useState<Announcement[]>([])
  const [unseenErrors, setUnseenErrors] = useState(0)
  // null until the first snapshot lands — that one only seeds the baseline, so
  // history never re-announces on mount.
  const seenRef = useRef<Map<string, RunOutcome> | null>(null)

  const dismiss = useCallback((key: string): void => {
    setToasts((cur) => cur.filter((t) => t.key !== key))
  }, [])

  const markErrorsSeen = useCallback((): void => setUnseenErrors(0), [])

  useEffect(() => {
    if (!snap) return
    const previous = seenRef.current
    // Rebuilt from the current window each time, which also prunes runs that
    // have aged out — the map can never grow without bound.
    const current = new Map<string, RunOutcome>()
    for (const run of snap.recent) current.set(run.executionId, run.outcome)
    seenRef.current = current
    if (previous == null) return

    const now = Date.now()
    // An unseen id counts as changed: a run that starts and finishes between two
    // polls must still announce.
    const fresh = snap.recent
      .filter((run) => previous.get(run.executionId) !== run.outcome)
      .map((run) => toAnnouncement(run, now))
      .filter((a): a is Announcement => a !== null)
    if (fresh.length === 0) return

    setToasts((cur) => {
      const known = new Set(cur.map((t) => t.key))
      const added = fresh.filter((a) => !known.has(a.key))
      if (added.length === 0) return cur
      return [...cur, ...added].slice(-MAX_TOASTS)
    })
    const errors = fresh.filter((a) => a.tone === 'error').length
    if (errors > 0) setUnseenErrors((n) => n + errors)
  }, [snap])

  // One sweep retires expired successes. Returning `cur` unchanged when nothing
  // expired keeps this from re-rendering (and restarting itself) every tick.
  useEffect(() => {
    if (!toasts.some((t) => t.expiresAt != null)) return
    const id = setInterval(() => {
      const now = Date.now()
      setToasts((cur) => {
        const kept = cur.filter((t) => t.expiresAt == null || t.expiresAt > now)
        return kept.length === cur.length ? cur : kept
      })
    }, EXPIRY_SWEEP_MS)
    return () => clearInterval(id)
  }, [toasts])

  return { toasts, dismiss, unseenErrors, markErrorsSeen }
}
