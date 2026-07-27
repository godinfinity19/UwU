import { SectionTitle } from '@/components/ui'
import { AudienceMapLazy } from './audience-map-lazy'
import type { CountryDatum } from './world-choropleth'

/**
 * Server-safe card that frames the audience world map. Renders the (client,
 * lazy) choropleth beside a compact "top 5 countries" list. With no data it
 * shows an empty state — it never fabricates a distribution.
 */

const compact = new Intl.NumberFormat('en-US', { notation: 'compact' })
const TOP_COUNT = 5

/** Inline globe (CSP-safe SVG, works in a Server Component — matches ui.tsx). */
function GlobeIcon({ className }: { className?: string }): JSX.Element {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18" />
    </svg>
  )
}

/**
 * One "top country" row: label · proportional bar · compact value. The bar is a
 * Vision UI progress bar — the info gradient in a barely-there track.
 */
function CountryRow({ datum, ratio }: { datum: CountryDatum; ratio: number }): JSX.Element {
  return (
    <li className="flex items-center gap-3">
      <span className="w-20 shrink-0 truncate text-sm text-fg">{datum.label ?? datum.code}</span>
      <span className="relative h-1.5 flex-1 overflow-hidden rounded-pill bg-border/40">
        <span
          className="bg-gradient-info absolute inset-y-0 start-0 rounded-pill"
          style={{ width: `${Math.max(ratio * 100, 6)}%` }}
        />
      </span>
      <span className="ltr tnum w-10 text-end text-sm font-bold text-fg">
        {compact.format(datum.value)}
      </span>
    </li>
  )
}

export interface AudienceMapCardProps {
  data: CountryDatum[]
  title?: string
}

export function AudienceMapCard({
  data,
  title = 'توزيع الجمهور حسب الدولة',
}: AudienceMapCardProps): JSX.Element {
  const heading = (
    <SectionTitle>
      <GlobeIcon className="h-4 w-4 text-brand-dark" />
      {title}
    </SectionTitle>
  )

  if (data.length === 0) {
    // No geo yet → still render the real (muted) world map so the feature is
    // visible, with an honest caption. We never fabricate a distribution.
    return (
      <section className="card p-[22px]">
        {heading}
        <div className="relative">
          <AudienceMapLazy data={[]} />
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            {/* A caption floating OVER the map, on the same `menu` gradient
                every other floating Vision UI layer uses. */}
            <span className="overlay-glass inline-flex items-center gap-2 overflow-hidden rounded-pill px-4 py-2 text-sm text-muted">
              <GlobeIcon className="h-4 w-4 text-brand-dark" />
              اربط منصاتك ليظهر توزيع جمهورك الحقيقي حسب الدولة
            </span>
          </div>
        </div>
      </section>
    )
  }

  const top = [...data].sort((a, b) => b.value - a.value).slice(0, TOP_COUNT)
  const maxValue = top[0]?.value ?? 0

  return (
    <section className="card p-[22px]">
      {heading}
      <div className="grid gap-6 lg:grid-cols-[1fr_220px]">
        <div className="min-w-0">
          <AudienceMapLazy data={data} />
        </div>
        <div>
          <p className="mb-4 text-xs font-medium text-muted">أعلى 5 دول</p>
          <ul className="space-y-3">
            {top.map((datum) => (
              <CountryRow
                key={datum.code}
                datum={datum}
                ratio={maxValue > 0 ? datum.value / maxValue : 0}
              />
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
