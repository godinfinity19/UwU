'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'

import { connectLive, type LiveSocket } from '@/lib/live/client'
import { startEventReread } from '@/lib/live/event-reread'
import { startQuietRefresh } from '@/lib/live/quiet-refresh'

type Props = { orgId: string; loadedAt: string; isShedding?: boolean }

/**
 * Keeps the dashboard live (ADR-091): one socket to the organisation's room,
 * and a re-read of the page (`router.refresh()`, the same gated server read as
 * a page load) when something newer than what it shows has changed, or when the
 * socket comes back after a gap. A page that heard nothing for a quarter of an
 * hour re-reads too, so its "Last checked" times stay true (W-40). A hidden tab
 * waits until it is seen. While the server sheds load, the re-reads after events
 * come further apart (`event-reread.ts`). Renders nothing; mounted once, by the dashboard shell,
 * for a signed-in person only.
 */
export function LiveUpdates({ orgId, loadedAt, isShedding = false }: Props): null {
  const router = useRouter()
  /* the server's time of the read this page shows; events carry the server's time too */
  const readAt = useRef(Date.parse(loadedAt))
  const shedding = useRef(isShedding)

  useEffect(() => {
    readAt.current = Date.parse(loadedAt)
    shedding.current = isShedding
  }, [loadedAt, isShedding])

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
    const page = startEventReread({
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      isVisible: () => document.visibilityState !== 'hidden',
      refresh: () => router.refresh(),
      readAt: () => readAt.current,
      isShedding: () => shedding.current,
    })
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') page.shown()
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
        onEvent: (event) => page.heard(Date.parse(event.at)),
        onReconnect: () => page.reconnected(),
      },
    )

    return () => {
      live.close()
      page.stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [orgId, router])

  return null
}
