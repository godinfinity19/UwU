'use client'

/**
 * Dashboard background driver: reads the chosen background mode from the
 * Appearance context and renders the Deep Ocean gradient only when selected.
 * The `image` and `solid` modes are pure CSS (body::before + data-bg), so this
 * component only decides whether the gradient layer mounts.
 */

import { GradientBackdrop } from './gradient-backdrop'
import { useAppearance } from '@/components/appearance/appearance-context'

export function AppBackdrop(): JSX.Element | null {
  const { bgMode } = useAppearance()
  // `pillar` is the historical stored value for "the standard animated /
  // decorative background" (kept to avoid churning saved preferences); it now
  // renders the pure-CSS ocean gradient.
  return bgMode === 'pillar' ? <GradientBackdrop /> : null
}

export default AppBackdrop
