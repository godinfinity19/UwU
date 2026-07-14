'use client'

/**
 * Performance gate for the WebGL orb. LCP is law here: the three.js chunk must
 * stay out of the initial JS and the canvas must not mount until it is actually
 * worth it. Two conditions must both hold before we swap the poster for WebGL:
 *   (a) desktop viewport — `matchMedia('(min-width: 1024px)')`, and
 *   (b) after first paint — scheduled via `requestIdleCallback` (setTimeout
 *       fallback), so hydration/LCP finish first.
 * On mobile, on reduced-motion, or before the gate opens we render `Poster`, a
 * CSS-only orb that costs nothing and holds the layout (no CLS, no WebGL).
 */

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * CSS-only stand-in for the orb: a brand-gradient core, a breathing halo, and a
 * slowly rotating ring. Exported so it can be reused wherever the WebGL scene is
 * unavailable. `aria-hidden` — purely decorative.
 */
export function Poster({ className }: { className?: string }): JSX.Element {
  return (
    <div
      aria-hidden
      className={cn('relative grid aspect-square w-full place-items-center', className)}
    >
      {/* Breathing brand halo. */}
      <div className="animate-pulse-glow absolute h-3/4 w-3/4 rounded-full bg-[radial-gradient(circle,rgb(var(--brand)/0.45),transparent_68%)] blur-2xl" />
      {/* Rotating accent ring. */}
      <div className="animate-spin-slow absolute h-2/3 w-2/3 rounded-full border border-white/10 [border-top-color:rgb(var(--brand-3))]" />
      {/* Gradient core with a soft top sheen. */}
      <div className="gradient-brand relative h-1/2 w-1/2 overflow-hidden rounded-full shadow-glow">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_25%,rgb(255_255_255/0.5),transparent_55%)]" />
      </div>
    </div>
  )
}

// The heavy scene. `ssr:false` keeps three.js off the server and out of the
// first load; the poster covers the brief client-side chunk fetch.
const Orb = dynamic(() => import('./hero-orb'), {
  ssr: false,
  loading: (): JSX.Element => <Poster />,
})

/**
 * Renders the poster until the desktop + post-LCP gate opens, then mounts the
 * WebGL orb. The outer box is `aspect-square`, so poster and canvas occupy the
 * exact same footprint — swapping them causes no layout shift.
 */
export function HeroOrbLazy({ className }: { className?: string }): JSX.Element {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let idleId: number | undefined
    let timeoutId: number | undefined
    let armed = false

    // Schedule the mount for idle time so LCP/hydration are never blocked.
    const arm = (): void => {
      if (armed || !desktop.matches || reduce.matches) return
      armed = true
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(() => setMounted(true), { timeout: 2000 })
      } else {
        timeoutId = window.setTimeout(() => setMounted(true), 1200)
      }
    }

    arm()
    // Re-evaluate if the viewport crosses into desktop after load (rotate/resize).
    desktop.addEventListener('change', arm)
    return () => {
      desktop.removeEventListener('change', arm)
      if (idleId !== undefined) window.cancelIdleCallback(idleId)
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [])

  return (
    <div className={cn('relative aspect-square w-full', className)}>
      {mounted ? <Orb /> : <Poster />}
    </div>
  )
}
