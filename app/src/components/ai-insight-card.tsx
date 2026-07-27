'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpLeft, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * "AI Insights" card — a `.card` (gradient + blur + the glowing hairline), an
 * info-gradient title pill and rotating insight lines, lit from the corner by a
 * soft violet bloom: Vision UI builds depth out of gradient light rather than
 * flat fills. The bottom-start corner is carved (`.notch-start`) so a floating
 * action button nests inside the notch. Purely presentational: pass ready-made
 * insight strings (computed server-side).
 */
export function AiInsightCard({
  insights,
  title = 'رؤى الذكاء الاصطناعي',
  href,
  className,
}: {
  insights: string[]
  title?: string
  href?: string
  className?: string
}): React.JSX.Element {
  const [i, setI] = useState(0)
  const count = insights.length
  const current = insights[i] ?? insights[0] ?? ''

  useEffect(() => {
    if (count < 2) return
    const t = setInterval(() => setI((v) => (v + 1) % count), 5000)
    return () => clearInterval(t)
  }, [count])

  // The hover lift lives on the wrapper, not the card: the FAB below is a
  // sibling, and only a shared transform keeps it seated in the carved notch.
  return (
    <div className={cn('group relative h-full', href && 'hover-lift', className)}>
      <div
        className={cn(
          'card relative h-full overflow-hidden p-[22px]',
          // Carve the bottom-start corner so the FAB can sit in the bite.
          href && 'notch-start',
          href && 'transition-colors group-hover:border-brand/40',
        )}
      >
        {/* Decorative bloom — a still, cheap radial glow, no animation loop. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -end-16 -top-20 h-48 w-48 rounded-full bg-brand-violet/30 blur-3xl"
        />

        <div className="relative flex items-center justify-between">
          <span className="rounded-pill bg-gradient-info inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-white">
            <Sparkles className="h-3.5 w-3.5" />
            {title}
          </span>

          {count > 1 && (
            <div className="flex items-center gap-0.5">
              {insights.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`الرؤية ${idx + 1}`}
                  onClick={() => setI(idx)}
                  // The visual dot is tiny, so the button around it carries the
                  // hit area rather than the dot itself.
                  className="group/dot flex h-7 items-center px-1"
                >
                  <span
                    className={cn(
                      'h-1.5 rounded-full transition-all duration-300',
                      idx === i
                        ? 'bg-gradient-info w-5'
                        : 'w-1.5 bg-muted/40 group-hover/dot:bg-muted/80',
                    )}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        <p className="relative mt-5 min-h-[3.5rem] max-w-[92%] text-base leading-relaxed text-fg">
          {current}
        </p>
      </div>

      {/* Floating action button, nested in the carved notch (physical bottom-left,
          which is the corner `.notch-start` actually masks). Sibling of the
          masked card so it isn't clipped. */}
      {href && (
        <Link
          href={href}
          aria-label="افتح التحليلات"
          className="btn-pop absolute bottom-1.5 left-1.5 flex h-11 w-11 items-center justify-center"
        >
          <ArrowUpLeft className="h-5 w-5" />
        </Link>
      )}
    </div>
  )
}
