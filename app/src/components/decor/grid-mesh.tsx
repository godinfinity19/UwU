import { cn } from '@/lib/utils'

/**
 * Faint blueprint grid, masked to fade toward the edges. Built with two
 * repeating linear-gradients (no SVG ids → safe to render multiple times).
 * Line color comes from `currentColor`, so tint it with a text-* class
 * (default: text-white/10 for gradient surfaces).
 */
export function GridMesh({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 text-white/10',
        '[background-image:linear-gradient(to_right,currentColor_1px,transparent_1px),linear-gradient(to_bottom,currentColor_1px,transparent_1px)]',
        '[background-size:32px_32px]',
        '[mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_78%)]',
        className,
      )}
    />
  )
}
