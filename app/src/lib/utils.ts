import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Merge Tailwind classes safely (dedupes conflicts). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export type Currency = 'USD' | 'EGP'

/** Static conversion rate for display only (USD → EGP). Refined later. */
export const USD_TO_EGP = 49

/** Format a USD amount in the chosen display currency. */
export function formatCurrency(amountUsd: number, currency: Currency): string {
  const value = currency === 'EGP' ? amountUsd * USD_TO_EGP : amountUsd
  const formatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: value >= 100 ? 0 : 2,
  })
  return formatter.format(value)
}

/** Format a price range like "$3 – $12". */
export function formatRange(low: number | null, high: number | null, currency: Currency): string {
  if (low === null && high === null) return '—'
  if (low !== null && high !== null && low !== high) {
    return `${formatCurrency(low, currency)} – ${formatCurrency(high, currency)}`
  }
  return formatCurrency((low ?? high) as number, currency)
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(iso))
}
