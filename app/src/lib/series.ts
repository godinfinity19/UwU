import { PLATFORM_SERIES, type Platform } from '@/lib/types';

/**
 * The categorical slot classes, written out in full.
 *
 * Tailwind extracts class names by scanning source text, so a template literal
 * like `bg-series-${n}` produces a class that exists in the markup and not in
 * the stylesheet — a bug that survives typecheck, lint and code review, and only
 * shows up as a colourless chart in the browser.
 *
 * One fixed slot per platform, assigned once and never cycled: colour follows
 * the entity, not its rank, so a filter that changes the series count must not
 * repaint the survivors.
 */

export const SERIES_BG: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'bg-series-1',
  2: 'bg-series-2',
  3: 'bg-series-3',
  4: 'bg-series-4',
  5: 'bg-series-5',
};

export const SERIES_TEXT: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'text-series-1',
  2: 'text-series-2',
  3: 'text-series-3',
  4: 'text-series-4',
  5: 'text-series-5',
};

export const SERIES_BORDER: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'border-series-1',
  2: 'border-series-2',
  3: 'border-series-3',
  4: 'border-series-4',
  5: 'border-series-5',
};

/** the raw value, for SVG attributes and framer-motion, which need a colour */
export const SERIES_HEX: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: '#D9542B',
  2: '#2C6EA8',
  3: '#B0810E',
  4: '#0E7C5A',
  5: '#7A4B8F',
};

export const platformBg = (p: Platform) => SERIES_BG[PLATFORM_SERIES[p]];
export const platformText = (p: Platform) => SERIES_TEXT[PLATFORM_SERIES[p]];
export const platformHex = (p: Platform) => SERIES_HEX[PLATFORM_SERIES[p]];
