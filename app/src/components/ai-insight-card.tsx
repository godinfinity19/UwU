'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpLeft, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * "AI Insights" card — a plain `.card` (white fill, hairline, no shadow, no
 * bloom: the spec allows no decorative gradients or glows), a quiet Action Blue
 * title chip and rotating insight lines. The bottom-start corner is carved
 * (`.notch-start`) so a floating action button nests inside the notch. Purely
 * presentational: pass ready-made insight strings (computed server-side).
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

  return (
    <div className={cn('group relative h-full', className)}>
      <div
        className={cn(
          'card card-static relative h-full overflow-hidden p-6',
          // Carve the bottom-start corner so the FAB can sit in the bite.
          href && 'notch-start',
          href && 'transition-colors group-hover:border-brand/40',
        )}
      >
        {/* Hairline blueprint grid — the only texture the spec allows here. */}

        <div className="relative flex items-center justify-between">
          <span className="rounded-pill inline-flex items-center gap-1.5 bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
            <Sparkles className="h-3.5 w-3.5" />
            {title}
          </span>

          {count > 1 && (
            <div className="flex items-center gap-1.5">
              {insights.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`الرؤية ${idx + 1}`}
                  onClick={() => setI(idx)}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    idx === i ? 'w-5 bg-brand' : 'w-1.5 bg-muted/40 hover:bg-muted/70',
                  )}
                />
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
