'use client'

/**
 * App-wide Side Rays background. A fixed, full-viewport layer behind all
 * content; the glass Materials refract it. Same LCP discipline as the other
 * WebGL islands (ADR-018/020/024): ogl loads via next/dynamic ssr:false and
 * the shader mounts only on desktop, not under prefers-reduced-motion, and
 * after requestIdleCallback; it unmounts while the tab is hidden.
 *
 * A CSS poster (static corner rays) always paints first, so mobile /
 * reduced-motion / pre-mount users still get the look with zero GPU. A scrim
 * over everything keeps text legible.
 */

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'

const SideRays = dynamic(() => import('./side-rays').then((m) => m.SideRays), {
  ssr: false,
})

export interface SideRaysBackdropProps {
  /** When false, the layer is not rendered at all (e.g. a non-rays bg mode). */
  enabled?: boolean
}

export function SideRaysBackdrop({ enabled = true }: SideRaysBackdropProps): JSX.Element | null {
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (!enabled) {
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
  }, [enabled])

  if (!enabled) return null

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-[3] overflow-hidden bg-black">
      {/* CSS poster — static corner rays from the top-right, always painted
          (mobile / pre-mount / reduced-motion). Yellow→blue like the shader. */}
      <div className="absolute inset-0 bg-[radial-gradient(120%_120%_at_100%_0%,rgba(234,179,8,0.28),transparent_46%),radial-gradient(90%_90%_at_100%_0%,rgba(150,200,255,0.22),transparent_60%)]" />
      {active && (
        <SideRays
          rayColor1="#EAB308"
          rayColor2="#96c8ff"
          speed={2.5}
          intensity={2}
          spread={2}
          origin="top-right"
          saturation={1.5}
          blend={0.75}
          falloff={1.6}
          opacity={1}
        />
      )}
      {/* Scrim: keep text/content readable over the rays. */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(6,6,10,0.5),rgba(6,6,10,0.32)_45%,rgba(6,6,10,0.55))]" />
    </div>
  )
}

export default SideRaysBackdrop
