'use client'

/**
 * App-wide Light Pillar background. A fixed, full-viewport layer behind all
 * content; the glass Materials refract it. Same LCP discipline as the other
 * WebGL islands (ADR-018/020): three.js loads via next/dynamic ssr:false and
 * the shader mounts only on desktop, not under prefers-reduced-motion, and
 * after requestIdleCallback; it unmounts while the tab is hidden.
 *
 * A CSS fallback (a static violet→pink vertical beam) always paints first, so
 * mobile / reduced-motion / pre-mount users still get the look with zero GPU.
 * A scrim over everything keeps text legible.
 */

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'

const LightPillar = dynamic(() => import('./light-pillar').then((m) => m.LightPillar), {
  ssr: false,
})

export interface LightPillarBackdropProps {
  /** When false, the layer is not rendered at all (e.g. a non-pillar bg mode). */
  enabled?: boolean
}

export function LightPillarBackdrop({ enabled = true }: LightPillarBackdropProps): JSX.Element | null {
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
      {/* CSS poster — a static beam tilted ~25° like the real pillar, always
          painted (mobile / pre-mount / reduced-motion). Screen-blended violet
          glow up top fading to pink at the base, matching mixBlendMode="screen". */}
      <div className="absolute inset-0 rotate-[25deg] scale-150 bg-[linear-gradient(180deg,rgba(82,39,255,0.5)_0%,rgba(123,80,255,0.34)_45%,rgba(255,159,252,0.42)_100%)] blur-3xl [mask-image:radial-gradient(42%_120%_at_50%_50%,#000_0%,transparent_72%)]" />
      {active && (
        <LightPillar
          topColor="#5227FF"
          bottomColor="#FF9FFC"
          intensity={1}
          rotationSpeed={0.3}
          glowAmount={0.002}
          pillarWidth={3}
          pillarHeight={0.4}
          noiseIntensity={0.5}
          pillarRotation={25}
          interactive={false}
          mixBlendMode="screen"
          quality="high"
        />
      )}
      {/* Scrim: keep text/content readable over the beam. */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(6,6,10,0.5),rgba(6,6,10,0.32)_45%,rgba(6,6,10,0.55))]" />
    </div>
  )
}

export default LightPillarBackdrop
