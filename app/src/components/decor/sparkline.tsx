import { cn } from '@/lib/utils'

const VIEW_W = 100
const VIEW_H = 32
const PAD_Y = 2

/**
 * Tiny decorative sparkline (inline SVG). Not a chart — no axes or data
 * semantics, just visual texture for stat tiles. Draws with `currentColor`
 * only (no gradient defs → no SVG id collisions), so tint via text-* classes;
 * the area wash sits high enough to read against the deep navy canvas.
 */
export function Sparkline({
  points = [4, 9, 6, 12, 8, 15, 11, 18],
  className,
}: {
  points?: number[]
  className?: string
}) {
  if (points.length < 2) return null

  const min = Math.min(...points)
  const range = Math.max(...points) - min || 1
  const usable = VIEW_H - PAD_Y * 2
  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * VIEW_W
    const y = VIEW_H - PAD_Y - ((p - min) / range) * usable
    return `${x.toFixed(1)} ${y.toFixed(1)}`
  })
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c}`).join(' ')

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      className={cn('overflow-visible', className)}
    >
      <path d={`${line} L${VIEW_W} ${VIEW_H} L0 ${VIEW_H} Z`} fill="currentColor" fillOpacity="0.22" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
