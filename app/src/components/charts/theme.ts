/**
 * Shared chart theme — one source of truth for the data-viz look. recharts needs
 * concrete color strings (it can't read CSS variables), so these mirror the
 * tokens in globals.css. Keep them in sync if the palette moves.
 */

/* «Apple» data-viz palette (ADR-033). The design spec defines a single accent
   and has no data-visualisation vocabulary, so a multi-series chart is an
   explicit extension: Action Blue leads, and the remaining series come from
   Apple's own system colour family rather than an invented ramp. Series colours
   are used as fills/strokes only — never as text — so the vivid tones are safe. */
export const CHART = {
  brand: '#0066cc', // primary series — Action Blue
  brandLight: '#2997ff', // gradient top / dark-surface sibling (Sky Link Blue)
  violet: '#30b0c7', // 2nd series — system teal
  sky: '#5856d6', // 3rd series — system indigo
  cyan: '#ff9500', // 4th series — system orange
  teal: '#ff2d55', // 5th series — system pink
  rose: '#af52de', // 6th series — system purple
  success: '#34c759', // system green — positive status
  warning: '#ff9500', // system orange — pending status
  danger: '#ff3b30', // system red — alert
  slate: '#7a7a7a', // ink-muted-48 — neutral series / axis labels
  grid: '#e0e0e0', // hairline
  axis: '#7a7a7a',
} as const

/** Tooltip surface shared by every recharts `<Tooltip>` — reads the theme
 * tokens (inline styles resolve CSS variables), so it follows light/dark. */
export const TOOLTIP_STYLE = {
  background: 'rgb(var(--card))',
  border: '1px solid rgb(var(--border))',
  borderRadius: 18,
  fontSize: 14,
  color: 'rgb(var(--fg))',
  boxShadow: 'var(--shadow-overlay)',
} as const

export const TOOLTIP_ITEM_STYLE = { color: 'rgb(var(--fg))' } as const
export const TOOLTIP_LABEL_STYLE = { color: 'rgb(var(--muted))', fontWeight: 600 } as const

/** Clip-status → color, using Apple's system status hues. */
export const CLIP_STATUS_COLOR: Record<string, string> = {
  published: CHART.success, // green — positive outcome
  approved: CHART.brand, // Action Blue
  scheduled: CHART.warning, // orange — pending
  draft: CHART.slate, // gray — neutral
  rejected: CHART.slate, // gray
  failed: CHART.danger, // red
}

/** Arabic labels for clip statuses (chart legends, badges). */
export const CLIP_STATUS_LABEL: Record<string, string> = {
  published: 'منشور',
  approved: 'معتمد',
  scheduled: 'مجدول',
  draft: 'مسودة',
  rejected: 'مرفوض',
  failed: 'فشل',
}
