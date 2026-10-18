/**
 * Shared chart theme — one source of truth for the data-viz look. recharts needs
 * concrete color strings (it can't read CSS variables), so these mirror the
 * tokens in globals.css. Keep them in sync if the palette moves.
 */

/* «Vision UI» data-viz palette (ADR-035). Unlike the previous system, Vision UI
   runs an accent PAIR — info blue and primary violet — so a multi-series chart
   comes straight from its own `gradients` block rather than an invented ramp:
   blue → cyan → violet → lavender, then the semantic green/amber. Series colours
   are fills and strokes only, never text, so the vivid tones are safe on the
   dark card gradient. */
export const CHART = {
  brand: '#0075ff', // info.main — primary series
  brandLight: '#21d4fd', // the cyan end of the info gradient (area/line tops)
  violet: '#4318ff', // primary.main — 2nd series
  sky: '#9f7aea', // primary.focus — 3rd series
  cyan: '#21d4fd', // 4th series
  teal: '#01b574', // 5th series — success green
  rose: '#ee5d50', // 6th series — error focus
  success: '#01b574',
  warning: '#ffb547',
  danger: '#e31a1a',
  slate: '#a0aec0', // text.main — neutral series (fills only, never text)
  grid: 'rgba(86, 87, 122, 0.45)', // borderCol at low alpha
  /* recharts writes tick colours as SVG presentation attributes, where `var()`
     is not resolved — so the axis cannot follow the theme through a token and
     has to be one value that passes in BOTH. Vision UI's #a0aec0 is 8.6:1 on
     the dark card but only 2.3:1 on the light one; grey.500 clears AA on both
     (4.8:1 dark / 4.6:1 light). */
  axis: '#718096',
} as const

/** Tooltip surface shared by every recharts `<Tooltip>` — Vision UI's `menu`
 * gradient with the system's overlay shadow, so it reads as the same material
 * as every other floating layer. Unlike axis ticks these are real inline CSS
 * styles, where `var()` DOES resolve, so the tooltip follows light/dark. */
export const TOOLTIP_STYLE = {
  background: 'var(--gradient-menu)',
  border: '1px solid rgb(var(--border) / 0.5)',
  borderRadius: 20,
  fontSize: 14,
  color: 'rgb(var(--fg))',
  boxShadow: 'var(--shadow-overlay)',
} as const

export const TOOLTIP_ITEM_STYLE = { color: 'rgb(var(--fg))' } as const
export const TOOLTIP_LABEL_STYLE = { color: 'rgb(var(--muted))', fontWeight: 500 } as const

/** Clip-status → color, using Vision UI's own semantic hues. */
export const CLIP_STATUS_COLOR: Record<string, string> = {
  published: CHART.success, // green — positive outcome
  approved: CHART.brand, // info blue
  scheduled: CHART.warning, // amber — pending
  draft: CHART.slate, // grey — neutral
  rejected: CHART.slate,
  failed: CHART.danger, // red
}

/** Labels for clip statuses (chart legends, badges). */
export const CLIP_STATUS_LABEL: Record<string, string> = {
  published: 'Published',
  approved: 'Approved',
  scheduled: 'Scheduled',
  draft: 'Draft',
  rejected: 'Rejected',
  failed: 'Failed',
}
