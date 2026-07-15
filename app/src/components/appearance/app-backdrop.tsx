'use client'

/**
 * Dashboard background driver: reads the chosen background mode from the
 * Appearance context and renders the Light Pillar only when it's selected.
 * The `image` and `solid` modes are pure CSS (body::before + data-bg), so this
 * component just owns the WebGL pillar's mount.
 */

import { SideRaysBackdrop } from '@/components/side-rays/side-rays-backdrop'
import { useAppearance } from '@/components/appearance/appearance-context'

export function AppBackdrop(): JSX.Element {
  const { bgMode } = useAppearance()
  // `pillar` is the historical value for "the animated WebGL background" mode
  // (kept to avoid churning the stored preference); it now drives Side Rays.
  return <SideRaysBackdrop enabled={bgMode === 'pillar'} />
}

export default AppBackdrop
