'use client'

import { useCurrency } from '@/components/currency-provider'
import { cn } from '@/lib/utils'
import type { Currency } from '@/lib/utils'

const OPTIONS: Currency[] = ['USD', 'EGP']

export function CurrencyToggle() {
  const { currency, setCurrency } = useCurrency()
  return (
    <div className="inline-flex rounded-lg border border-border input-glass p-0.5">
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setCurrency(option)}
          className={cn(
            'rounded-md px-2.5 py-1 text-xs font-semibold transition',
            currency === option ? 'bg-brand text-white' : 'text-muted hover:text-fg',
          )}
        >
          {option === 'USD' ? 'دولار' : 'جنيه'}
        </button>
      ))}
    </div>
  )
}
