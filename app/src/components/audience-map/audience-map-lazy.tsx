'use client'

import dynamic from 'next/dynamic'
import type { CountryDatum } from './world-choropleth'

/**
 * Lazy boundary for the world map. The map pulls in d3-geo, topojson-client and
 * the ~100KB world atlas — none of which belong in the initial bundle — so it is
 * split behind `next/dynamic({ ssr:false })` and a skeleton holds its space
 * (no layout shift). `ssr:false` is required: the map measures the DOM to fit
 * the projection. Importing only the *type* of CountryDatum keeps this file
 * free of the heavy chunk.
 */

const SKELETON_HEIGHT = 340

/** Placeholder well: the glowing Vision UI hairline over a faint glass fill. */
function MapSkeleton(): JSX.Element {
  return (
    <div
      aria-hidden
      className="ring-gradient w-full animate-pulse rounded-card bg-white/[0.03]"
      style={{ height: SKELETON_HEIGHT }}
    />
  )
}

const WorldChoropleth = dynamic(
  () => import('./world-choropleth').then((m) => m.WorldChoropleth),
  { ssr: false, loading: () => <MapSkeleton /> },
)

export interface AudienceMapLazyProps {
  data: CountryDatum[]
  height?: number
}

export function AudienceMapLazy(props: AudienceMapLazyProps): JSX.Element {
  return <WorldChoropleth {...props} />
}
