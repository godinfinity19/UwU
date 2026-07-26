'use client'

import { useCurrency } from '@/components/currency-provider'
import { cn } from '@/lib/utils'
import type { Currency } from '@/lib/utils'

const OPTIONS: Currency[] = ['USD', 'EGP']

/**
 * USD/EGP segmented control in the topbar. Same selection grammar as the theme
 * toggle: Action Blue text on the faintest brand wash inside a hairline pill —
 * never a saturated filled cell (which loses contrast on the dark tokens).
 */
export function CurrencyToggle() {
  const { currency, setCurrency } = useCurrency()
  return (
    <div className="inline-flex rounded-pill border border-border bg-card2 p-1">
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setCurrency(option)}
          aria-pressed={currency === option}
          className={cn(
            'rounded-pill px-3 py-1.5 text-xs font-semibold transition-colors',
            currency === option
              ? // Outline + wash, not colour alone: the wash is nearly invisible
                // against the container it sits in.
                'bg-brand-soft text-brand ring-1 ring-inset ring-brand'
              : 'text-muted hover:text-fg',
          )}
        >
          {option === 'USD' ? 'دولار' : 'جنيه'}
        </button>
      ))}
    </div>
  )
}
