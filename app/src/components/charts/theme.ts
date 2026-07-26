/**
 * Shared chart theme — one source of truth for the data-viz look. recharts needs
 * concrete color strings (it can't read CSS variables), so these mirror the
 * tokens in globals.css. Keep them in sync if the palette moves.
 */

/* «Rhombus» data-viz palette (ADR-032) — the kit's own series colors, in its
   own order: purple → teal → coral → yellow → pink. Taken from the Figma file's
   variables (Brand color/1-Primary, Brand color/1-Secondary, Additional 1–3). */
export const CHART = {
  brand: '#775DA6', // primary series — kit purple
  brandLight: '#9B85C9', // gradient top — lighter purple
  violet: '#70B6C1', // 2nd series — kit teal
  sky: '#F9837C', // 3rd series — kit coral
  cyan: '#F3CC5C', // 4th series — kit yellow
  teal: '#FFB1B7', // 5th series — kit pink
  rose: '#B9A7D6', // 6th series — pale purple
  success: '#70B6C1', // kit teal — positive status
  warning: '#F3CC5C', // kit yellow — pending status
  danger: '#F9837C', // kit coral — alert (kit Color sign/-Alert)
  slate: '#898989', // kit secondary text gray
  grid: '#DCDCDC', // kit hairline
  axis: '#898989',
} as const

/** Tooltip surface shared by every recharts `<Tooltip>` — reads the theme
 * tokens (inline styles resolve CSS variables), so it follows light/dark. */
export const TOOLTIP_STYLE = {
  background: 'rgb(var(--card))',
  border: '1px solid rgb(var(--border))',
  borderRadius: 12,
  fontSize: 12,
  color: 'rgb(var(--fg))',
  boxShadow: '0 8px 24px rgb(0 0 0 / 0.14)',
} as const

export const TOOLTIP_ITEM_STYLE = { color: 'rgb(var(--fg))' } as const
export const TOOLTIP_LABEL_STYLE = { color: 'rgb(var(--muted))', fontWeight: 600 } as const

/** Clip-status → color, using the kit's own hues. */
export const CLIP_STATUS_COLOR: Record<string, string> = {
  published: CHART.success, // teal — positive outcome
  approved: CHART.brand, // purple
  scheduled: CHART.warning, // yellow — pending
  draft: CHART.rose, // pale purple — neutral
  rejected: CHART.slate, // gray
  failed: CHART.danger, // coral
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
