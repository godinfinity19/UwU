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

function MapSkeleton(): JSX.Element {
  return (
    <div
      aria-hidden
      className="w-full animate-pulse rounded-xl bg-white/[0.02] ring-1 ring-inset ring-white/5"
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
