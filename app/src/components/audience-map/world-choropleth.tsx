'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import type { Feature, FeatureCollection, Geometry } from 'geojson'
import type { GeometryCollection, Topology } from 'topojson-specification'
import { geoEqualEarth, geoPath, type GeoPermissibleObjects } from 'd3-geo'
import { feature } from 'topojson-client'
import { CHART, TOOLTIP_STYLE } from '@/components/charts/theme'

/**
 * A single country metric. `code` is an ISO 3166-1 **numeric** id (e.g. "818"
 * for Egypt) OR the English country name (e.g. "Egypt") — the map matches on
 * the numeric id first, then falls back to a case-insensitive name compare.
 */
export interface CountryDatum {
  code: string
  label?: string
  value: number
}

/** The only property we read off each world-atlas geometry. */
interface CountryProps {
  name?: string
}

/** A country ready to paint: its SVG path + resolved fill/label/value. */
interface Shape {
  key: string
  path: string
  fill: string
  stroke: string
  name: string
  value: number | null
}

/** Live tooltip: pointer position (relative to the map box) + content. */
interface Tip {
  x: number
  y: number
  name: string
  value: number | null
  flip: boolean
}

/**
 * Equal Earth's world bounds are ~2.025× wider than tall (measured against
 * countries-110m). Driving the viewBox from this ratio makes the map fill its
 * box edge-to-edge with no vertical letterboxing.
 */
const WORLD_ASPECT = 2.0253
const DEFAULT_HEIGHT = 340

/* Land fills/strokes are applied as inline STYLE (not SVG presentation
   attributes) so they can read the theme tokens and follow light/dark. */

/** Countries with no data: Vision UI's sidenav tile — one step above the card
    gradient and below the canvas void, so the landmass reads on the navy. */
const NO_DATA_FILL = 'rgb(var(--card-2))'
const NO_DATA_STROKE = 'rgb(var(--border) / 0.7)'
/** Countries with data are separated by the canvas, so shapes stay legible. */
const DATA_STROKE = 'rgb(var(--bg))'
/** Hover outline: the bright end of the info gradient. */
const HOVER_STROKE = 'rgb(var(--brand-on-dark))'

/**
 * Sequential low→high ramp built from Vision UI's own accent pair, brightening
 * with the value so high countries glow against the navy: primary violet →
 * info blue → the gradient's cyan. A colour SCALE is data, not decoration,
 * which is why the legend below renders it as a gradient bar.
 */
const RAMP = [CHART.violet, CHART.brand, CHART.brandLight] as const
const LEGEND_GRADIENT = `linear-gradient(to right, ${RAMP.join(', ')})`

const compact = new Intl.NumberFormat('en-US', { notation: 'compact' })

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Linear RGB blend of two "#rrggbb" colors (t: 0 → a, 1 → b). */
function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const r = Math.round(ar + (br - ar) * t)
  const g = Math.round(ag + (bg - ag) * t)
  const bl = Math.round(ab + (bb - ab) * t)
  return `rgb(${r} ${g} ${bl})`
}

/** Map t∈[0,1] onto the multi-stop RAMP. */
function rampColor(t: number): string {
  const clamped = Math.min(1, Math.max(0, t))
  const segments = RAMP.length - 1
  const scaled = clamped * segments
  const i = Math.min(segments - 1, Math.floor(scaled))
  const from = RAMP[i] ?? RAMP[0]
  const to = RAMP[i + 1] ?? RAMP[RAMP.length - 1] ?? RAMP[0]
  return mix(from, to, scaled - i)
}

/** Skeleton block shown while the TopoJSON chunk streams in (no layout shift). */
function MapSkeleton({ height }: { height: number }): JSX.Element {
  return (
    <div
      aria-hidden
      className="ring-gradient w-full animate-pulse rounded-card bg-white/[0.03]"
      style={{ height }}
    />
  )
}

/** Horizontal low→high legend. Forced LTR: a value scale always reads min→max. */
function Legend({ min, max }: { min: number; max: number }): JSX.Element {
  return (
    <div dir="ltr" className="mt-4 flex items-center gap-3">
      <span className="tnum text-xs text-muted">{compact.format(min)}</span>
      <span
        aria-hidden
        className="h-2 flex-1 rounded-pill"
        style={{ backgroundImage: LEGEND_GRADIENT }}
      />
      <span className="tnum text-xs text-muted">{compact.format(max)}</span>
    </div>
  )
}

/**
 * Interactive world choropleth. The ~100KB TopoJSON is dynamically imported in
 * an effect (its own chunk, browser-only) and this whole module is meant to be
 * mounted via `next/dynamic({ ssr:false })`, so neither d3-geo nor the atlas
 * ever reach the initial bundle. Fills encode `data.value` on the accent RAMP
 * above; countries without data stay on the neutral tile fill.
 */
export function WorldChoropleth({
  data,
  height = DEFAULT_HEIGHT,
}: {
  data: CountryDatum[]
  height?: number
}): JSX.Element {
  const [features, setFeatures] = useState<Feature<Geometry, CountryProps>[] | null>(null)
  const [hoverKey, setHoverKey] = useState<string | null>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const h = height
  const w = Math.round(h * WORLD_ASPECT)

  useEffect(() => {
    let alive = true
    // Code-split the atlas: it loads only once this client component mounts,
    // and lands in its own chunk rather than the map/vendor bundle.
    void import('world-atlas/countries-110m.json')
      .then((mod) => {
        if (!alive) return
        const topo = (mod.default ?? mod) as unknown as Topology
        const countries = topo.objects.countries as unknown as GeometryCollection
        const fc = feature(topo, countries) as unknown as FeatureCollection<Geometry, CountryProps>
        setFeatures(fc.features)
      })
      .catch(() => {
        // Leave the skeleton up on failure rather than throwing during paint.
      })
    return () => {
      alive = false
    }
  }, [])

  // Domain of the color scale, from the caller's values only (no fabrication).
  const { min, max } = useMemo(() => {
    const values = data.map((d) => d.value).filter((v) => Number.isFinite(v))
    if (values.length === 0) return { min: 0, max: 0 }
    return { min: Math.min(...values), max: Math.max(...values) }
  }, [data])

  // Lookup keyed by the raw code AND lowercased, so a numeric id ("818") and a
  // country name ("Egypt") both resolve against a feature's id / properties.name.
  const valueByKey = useMemo(() => {
    const byKey = new Map<string, CountryDatum>()
    for (const datum of data) byKey.set(datum.code.trim().toLowerCase(), datum)
    return byKey
  }, [data])

  const shapes = useMemo<Shape[]>(() => {
    if (!features) return []
    const collection: FeatureCollection<Geometry, CountryProps> = {
      type: 'FeatureCollection',
      features,
    }
    // fitSize centers + scales the whole world into the viewBox box.
    const projection = geoEqualEarth().fitSize([w, h], collection as GeoPermissibleObjects)
    const toPath = geoPath(projection)
    const span = max - min

    const out: Shape[] = []
    for (const [index, f] of features.entries()) {
      const path = toPath(f as GeoPermissibleObjects)
      if (!path) continue // skip geometries that project to nothing
      const id = f.id != null ? String(f.id).toLowerCase() : ''
      const name = f.properties?.name ?? ''
      const datum = valueByKey.get(id) ?? (name ? valueByKey.get(name.toLowerCase()) : undefined)
      // Narrow to a concrete number so noUncheckedIndexedAccess/strict are happy.
      const value = datum != null && Number.isFinite(datum.value) ? datum.value : null
      const t = value != null ? (span > 0 ? (value - min) / span : 1) : 0
      out.push({
        key: id || name || String(index),
        path,
        fill: value != null ? rampColor(t) : NO_DATA_FILL,
        stroke: value != null ? DATA_STROKE : NO_DATA_STROKE,
        name: datum?.label ?? (name || '—'),
        value,
      })
    }
    return out
  }, [features, valueByKey, min, max, w, h])

  const handleMove = useCallback((event: ReactMouseEvent<SVGPathElement>, shape: Shape) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    // Flip the tooltip to the pointer's other side near the box edge.
    setTip({ x, y, name: shape.name, value: shape.value, flip: x > rect.width / 2 })
  }, [])

  const clear = useCallback(() => {
    setHoverKey(null)
    setTip(null)
  }, [])

  // Memoized so ordinary pointer moves (which only touch `tip`) don't re-render
  // all ~177 <path> nodes — only a hover change (new country) rebuilds them.
  const paths = useMemo(
    () =>
      shapes.map((shape) => {
        const active = shape.key === hoverKey
        return (
          <path
            key={shape.key}
            d={shape.path}
            style={{ fill: shape.fill, stroke: active ? HOVER_STROKE : shape.stroke }}
            strokeWidth={active ? 1.4 : 0.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="transition-[stroke] duration-150"
            onMouseEnter={() => setHoverKey(shape.key)}
            onMouseMove={(event) => handleMove(event, shape)}
          />
        )
      }),
    [shapes, hoverKey, handleMove],
  )

  if (!features) return <MapSkeleton height={h} />

  return (
    <div className="w-full">
      <div ref={containerRef} className="relative w-full" style={{ height: h }}>
        <svg
          viewBox={`0 0 ${w} ${h}`}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="خريطة توزيع الجمهور حسب الدولة"
          className="block"
          onMouseLeave={clear}
        >
          {paths}
        </svg>

        {tip && (
          <div
            className="pointer-events-none absolute z-10 whitespace-nowrap px-4 py-2 text-sm"
            style={{
              ...TOOLTIP_STYLE,
              left: tip.x,
              top: tip.y,
              transform: `translate(${tip.flip ? 'calc(-100% - 12px)' : '12px'}, -50%)`,
            }}
          >
            <span className="font-medium">{tip.name}</span>
            {tip.value != null && (
              <span className="ms-2 ltr tnum font-bold" style={{ color: CHART.brandLight }}>
                {compact.format(tip.value)}
              </span>
            )}
          </div>
        )}
      </div>

      <Legend min={min} max={max} />
    </div>
  )
}
