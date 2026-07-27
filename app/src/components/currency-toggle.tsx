'use client'

import { useCurrency } from '@/components/currency-provider'
import { cn } from '@/lib/utils'
import type { Currency } from '@/lib/utils'

const OPTIONS: Currency[] = ['USD', 'EGP']

/**
 * USD/EGP segmented control in the topbar. Same selection grammar as the theme
 * toggle and the chip: the selected cell takes Vision UI's info blue→cyan
 * gradient, the rest stay quiet muted text inside a hairline pill.
 */
export function CurrencyToggle() {
  const { currency, setCurrency } = useCurrency()
  return (
    <div className="inline-flex rounded-pill border border-border/60 bg-card2 p-1">
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setCurrency(option)}
          aria-pressed={currency === option}
          className={cn(
            'rounded-pill px-3 py-1.5 text-xs font-semibold transition-colors',
            currency === option
              ? // The gradient fill is the selection cue — weight and colour
                // both change, so it never reads as colour alone.
                'bg-gradient-info text-white shadow-sm'
              : 'text-muted hover:text-fg',
          )}
        >
          {option === 'USD' ? 'دولار' : 'جنيه'}
        </button>
      ))}
    </div>
  )
}
