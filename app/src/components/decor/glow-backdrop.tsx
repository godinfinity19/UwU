import { cn } from '@/lib/utils'

type GlowTone = 'brand' | 'light'

/**
 * A single, intentional ambient glow behind a section — NOT a field of floating
 * colored blobs (those muddy the canvas). One soft bloom, statically placed,
 * low-opacity. Parent must be `relative`; render this as the first child so
 * content paints above it.
 *
 * - `brand`  → a faint blue bloom for dark page sections.
 * - `light`  → brighter white/sky bloom for use on gradient (hero) surfaces.
 */
export function GlowBackdrop({
  tone = 'brand',
  className,
}: {
  tone?: GlowTone
  className?: string
}) {
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}
    >
      {tone === 'brand' ? (
        <div className="absolute inset-x-0 -top-24 mx-auto h-72 w-[min(680px,90%)] rounded-full bg-[radial-gradient(ellipse_at_center,rgb(var(--brand)/0.14),transparent_68%)] blur-2xl" />
      ) : (
        <>
          <div className="absolute -end-16 -top-20 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgb(255_255_255/0.22),transparent_70%)]" />
          <div className="absolute -bottom-24 start-1/4 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgb(var(--brand-3)/0.3),transparent_70%)]" />
        </>
      )}
    </div>
  )
}
