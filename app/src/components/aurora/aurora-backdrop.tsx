'use client'

/**
 * The app's living backdrop layer. The marble wallpaper + scrim live in CSS
 * (`body::before`) so there's always a correct, zero-JS base (and the mobile /
 * reduced-motion fallback). This mounts the animated <Aurora> canvas ON TOP of
 * that wallpaper but BEHIND all content, and only when it's actually worth it:
 *   - desktop viewport (`matchMedia('(min-width:1024px)')`),
 *   - not `prefers-reduced-motion`,
 *   - after first paint (`requestIdleCallback`) so LCP/hydration finish first.
 * It also pauses (unmounts) while the tab is hidden to spare the GPU/battery.
 * three.js-orb sibling policy — same discipline (see ADR-018).
 */

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import { useAppearance } from '@/components/appearance/appearance-context'

// ogl stays out of the initial bundle; it loads only once this island mounts.
const Aurora = dynamic(() => import('./aurora').then((m) => m.Aurora), { ssr: false })

/** Neutral silver-teal stops — matches the marble, never a vivid gradient. */
const STOPS: [string, string, string] = ['#8fa6ad', '#cfd9dd', '#8fa6ad']

export function AuroraBackdrop(): JSX.Element {
  const { bgMode } = useAppearance()
  const [active, setActive] = useState(false)
  const auroraChosen = bgMode === 'aurora'

  useEffect(() => {
    // The aurora only runs when it's the chosen background AND the device/prefs
    // make it worthwhile. When another background is picked, tear it down.
    if (!auroraChosen) {
      setActive(false)
      return
    }

    const desktop = window.matchMedia('(min-width: 1024px)')
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    let idleId: number | undefined
    let timeoutId: number | undefined

    const shouldRun = (): boolean => desktop.matches && !reduce.matches && !document.hidden

    const evaluate = (): void => {
      if (shouldRun()) {
        // Defer the first mount to idle so it never competes with LCP.
        if (typeof window.requestIdleCallback === 'function') {
          idleId = window.requestIdleCallback(() => setActive(true), { timeout: 2000 })
        } else {
          timeoutId = window.setTimeout(() => setActive(true), 1200)
        }
      } else {
        setActive(false)
      }
    }

    const onVisibility = (): void => {
      if (document.hidden) setActive(false)
      else evaluate()
    }

    evaluate()
    desktop.addEventListener('change', evaluate)
    reduce.addEventListener('change', evaluate)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      desktop.removeEventListener('change', evaluate)
      reduce.removeEventListener('change', evaluate)
      document.removeEventListener('visibilitychange', onVisibility)
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId)
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [auroraChosen])

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-[2] overflow-hidden opacity-70 mix-blend-screen [mask-image:linear-gradient(to_bottom,black,black_72%,transparent)]"
    >
      {active && <Aurora colorStops={STOPS} amplitude={0.8} blend={0.5} speed={0.4} />}
    </div>
  )
}

export default AuroraBackdrop
