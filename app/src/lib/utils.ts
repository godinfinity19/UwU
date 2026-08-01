import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * The project's OWN scale names, taught to tailwind-merge.
 *
 * ## 🔴 The bug this exists to kill
 *
 * `cn('text-white', 'text-card')` used to return **`text-card` alone**. Not a
 * styling accident — a rule doing exactly what it was configured to do.
 * tailwind-merge decides which classes conflict by matching the suffix against
 * the scales it knows, and it only knows Tailwind's DEFAULTS: `text-sm`,
 * `text-lg`, `text-red-500`. This config REPLACES `fontSize` with named steps —
 * `card`, `lead`, `sub`, `body`, `stat` — none of which look like a font size to
 * a library that has never seen this config. So `text-card` fell through to the
 * text-COLOUR group, landed in the same group as `text-white`, and won by being
 * last. The element ended up with no colour class at all and inherited the
 * page's ink.
 *
 * That is why the platform names rendered BLACK on black cards: the markup said
 * `text-white` and the DOM never received it.
 *
 * It is the same shape as the `card`/`tile`/`ink` trap documented in
 * `tailwind.config.ts` — one name, two scales, and something else resolving the
 * tie — except the resolver here is a runtime library rather than a plugin
 * order. Both halves have to be told, so both are.
 *
 * ⚠️ Adding a step to `fontSize`, `borderRadius` or `boxShadow` in the config
 * means adding it HERE too. A step this file does not know about is a class that
 * can be silently deleted at runtime while typecheck, lint, build and the
 * dead-class gate all stay green.
 */
const FONT_SIZES = [
  'body',
  'card',
  'sub',
  'lead',
  'stat',
  'tile',
  'page',
  'hero',
  'kpi',
  'display',
  'mono-xs',
  'mono-sm',
  'mono',
  'mono-lg',
  'site-lede',
  'site-title',
  'site-hero',
] as const

const RADII = ['in', 'card', 'shell', 'canvas', 'pill', 'button', 'form'] as const

const SHADOWS = ['hair', 'card', 'lift', 'pop', 'product', 'inset', 'glass-inset'] as const

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: [...FONT_SIZES] }],
      rounded: [{ rounded: [...RADII] }],
      'shadow': [{ shadow: [...SHADOWS] }],
    },
  },
})

/** Merge Tailwind classes safely (dedupes real conflicts, and only those). */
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
