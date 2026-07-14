'use client'

/**
 * Dashboard background driver: reads the chosen background mode from the
 * Appearance context and renders the Light Pillar only when it's selected.
 * The `image` and `solid` modes are pure CSS (body::before + data-bg), so this
 * component just owns the WebGL pillar's mount.
 */

import { LightPillarBackdrop } from '@/components/light-pillar/light-pillar-backdrop'
import { useAppearance } from '@/components/appearance/appearance-context'

export function AppBackdrop(): JSX.Element {
  const { bgMode } = useAppearance()
  return <LightPillarBackdrop enabled={bgMode === 'pillar'} />
}

export default AppBackdrop
