'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'

import { connectLive, type LiveSocket } from '@/lib/live/client'
import { startQuietRefresh } from '@/lib/live/quiet-refresh'

/** How long a page waits after an event before it re-reads, so a burst of runs costs one read. */
const REREAD_AFTER_MS = 1_500

/**
 * Keeps the dashboard live (ADR-091): one socket to the organisation's room,
 * and a re-read of the page (`router.refresh()`, the same gated server read as
 * a page load) when something newer than what it shows has changed, or when the
 * socket comes back after a gap. A page that heard nothing for a quarter of an
 * hour re-reads too, so its "Last checked" times stay true (W-40). A hidden tab
 * waits until it is seen. Renders nothing; mounted once, by the dashboard shell,
 * for a signed-in person only.
 */
export function LiveUpdates({ orgId, loadedAt }: { orgId: string; loadedAt: string }): null {
  const router = useRouter()
  /* the server's time of the read this page shows; events carry the server's time too */
  const readAt = useRef(Date.parse(loadedAt))

  useEffect(() => {
    readAt.current = Date.parse(loadedAt)
  }, [loadedAt])

  /* restarted by every read (a new `loadedAt`), so it fires only after a quiet quarter of an hour */
  useEffect(() => {
    const quiet = startQuietRefresh({
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      isVisible: () => document.visibilityState === 'visible',
      refresh: () => router.refresh(),
    })
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') quiet.shown()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      quiet.stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [loadedAt, router])

  useEffect(() => {
    let newest = 0
    let pending: ReturnType<typeof setTimeout> | null = null
    let staleWhileHidden = false

    const reread = (): void => {
      pending = null
      if (document.visibilityState === 'hidden') {
        staleWhileHidden = true
        return
      }
      if (newest > readAt.current) {
        newest = 0
        router.refresh()
      }
    }
    const schedule = (): void => {
      if (pending === null) pending = setTimeout(reread, REREAD_AFTER_MS)
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible' && staleWhileHidden) {
        staleWhileHidden = false
        schedule()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    const live = connectLive(
      {
        pageUrl: window.location.href,
        orgId,
        fetchTicket: async (url) => {
          const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
          return { status: response.status, body: response.ok ? ((await response.json()) as unknown) : null }
        },
        openSocket: (url) => new WebSocket(url) as unknown as LiveSocket,
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      },
      {
        onEvent: (event) => {
          const at = Date.parse(event.at)
          if (at <= readAt.current) return
          newest = Math.max(newest, at)
          schedule()
        },
        onReconnect: () => {
          newest = Number.POSITIVE_INFINITY
          schedule()
        },
      },
    )

    return () => {
      live.close()
      if (pending !== null) clearTimeout(pending)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [orgId, router])

  return null
}
