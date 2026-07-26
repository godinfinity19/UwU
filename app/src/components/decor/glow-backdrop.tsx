import { cn } from '@/lib/utils'

type GlowTone = 'brand' | 'light'

/**
 * Ambient glow layer — INERT under Raw Studio (ADR-031): brutalism bans blurred
 * gradient blooms, so the layer keeps its slot but paints nothing. Kept (rather
 * than deleted) so existing call sites need no changes. Parent must be
 * `relative`; render this as the first child so content paints above it.
 *
 * - `brand`  → previously a faint brand bloom for dark page sections.
 * - `light`  → previously a white/sky bloom for hero surfaces.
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
        <div className="absolute inset-x-0 -top-24 mx-auto h-72 w-[min(680px,90%)] rounded-full" />
      ) : (
        <>
          <div className="absolute -end-16 -top-20 h-64 w-64 rounded-full" />
          <div className="absolute -bottom-24 start-1/4 h-72 w-72 rounded-full" />
        </>
      )}
    </div>
  )
}
