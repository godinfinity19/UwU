'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpLeft, Sparkles } from 'lucide-react'
import { GridMesh } from '@/components/decor'
import { cn } from '@/lib/utils'

/**
 * "AI Insights" card — a dark surface with ONE intentional blue bloom, a
 * gradient chip, and rotating insight lines. The bottom-start corner is carved
 * (`.notch-start`) so a floating action button nests inside the notch, exactly
 * like the reference card. Purely presentational: pass ready-made insight
 * strings (computed server-side).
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
          'card card-static relative h-full overflow-hidden p-5',
          // Carve the bottom-start corner so the FAB can sit in the bite.
          href && 'notch-start',
          href && 'transition-colors group-hover:border-brand/40',
        )}
      >
        {/* One correct, focal blue bloom — low and centered, behind the dots,
            NEVER a wash under the body text. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-16 start-1/4 h-52 w-52 rounded-full bg-[radial-gradient(circle,rgb(var(--brand)/0.28),transparent_70%)] blur-md"
        />
        <GridMesh className="text-white/[0.03]" />

        <div className="relative flex items-center justify-between">
          <span className="gradient-brand animate-shimmer inline-flex items-center gap-1.5 rounded-full bg-[linear-gradient(110deg,rgb(66_116_247),rgb(139_92_246),rgb(56_189_248),rgb(66_116_247))] px-2.5 py-1 text-xs font-bold text-white shadow-glow">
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

        <p className="relative mt-5 min-h-[3.5rem] max-w-[92%] text-[15px] font-medium leading-relaxed text-fg/90">
          {current}
        </p>
      </div>

      {/* Floating action button, nested in the carved notch (physical bottom-left,
          which is the RTL "forward" corner). Sibling of the masked card so it
          isn't clipped. */}
      {href && (
        <Link
          href={href}
          aria-label="افتح التحليلات"
          className="gradient-brand absolute bottom-1.5 left-1.5 flex h-11 w-11 items-center justify-center rounded-full text-white shadow-glow ring-1 ring-inset ring-white/20 transition-transform duration-300 hover:scale-110 group-hover:-translate-y-0.5"
        >
          <ArrowUpLeft className="h-5 w-5" />
        </Link>
      )}
    </div>
  )
}
