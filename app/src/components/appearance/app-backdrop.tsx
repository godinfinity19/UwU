'use client'

/**
 * Dashboard background driver: reads the chosen background mode from the
 * Appearance context and mounts the default canvas layer only when selected.
 * The `image` and `solid` modes are pure CSS (body::before + data-bg), so this
 * component only decides whether the canvas layer mounts.
 */

import { GradientBackdrop } from './gradient-backdrop'
import { useAppearance } from '@/components/appearance/appearance-context'

export function AppBackdrop(): JSX.Element | null {
  const { bgMode } = useAppearance()
  // `pillar` is the historical stored value for "the standard decorative
  // background" (kept to avoid churning saved preferences); under «Apple»
  // (ADR-033) it resolves to the flat parchment canvas — no gradient.
  return bgMode === 'pillar' ? <GradientBackdrop /> : null
}

export default AppBackdrop
