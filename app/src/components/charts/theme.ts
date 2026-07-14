/**
 * Shared chart theme — one source of truth for the dark "fintech" data-viz look.
 * recharts needs concrete color strings (it can't read CSS variables), so these
 * mirror the dark tokens in globals.css. Keep them in sync if the palette moves.
 */

/* Neutral Apple data-viz palette: series are a grayscale ramp (light→dark
   silver), and the ONLY hues are Apple's semantics (green/amber/red) reserved
   for genuine status. No brand hue on charts. */
export const CHART = {
  brand: '#E5E5EA', // primary series — bright silver
  brandLight: '#F5F5F7', // gradient top — near-white
  violet: '#AEAEB2', // 2nd series — systemGray2
  sky: '#8E8E93', // 3rd series — systemGray
  cyan: '#C7C7CC', // 4th series — light graphite
  teal: '#636366', // 5th series — dark graphite
  rose: '#48484A', // 6th series — graphite
  success: '#30D158', // systemGreen — status only
  warning: '#FF9F0A', // systemOrange — status only
  danger: '#FF453A', // systemRed — status only
  slate: '#98989D', // neutral gray
  grid: 'rgb(255 255 255 / 0.06)',
  axis: '#98989D',
} as const

/** Tooltip surface shared by every recharts `<Tooltip>` — reads the theme
 * tokens (inline styles resolve CSS variables), so it follows light/dark. */
export const TOOLTIP_STYLE = {
  background: 'rgb(var(--card))',
  border: '1px solid rgb(var(--border))',
  borderRadius: 12,
  fontSize: 12,
  color: 'rgb(var(--fg))',
  boxShadow: '0 16px 44px rgb(0 0 0 / 0.45)',
} as const

export const TOOLTIP_ITEM_STYLE = { color: 'rgb(var(--fg))' } as const
export const TOOLTIP_LABEL_STYLE = { color: 'rgb(var(--muted))', fontWeight: 600 } as const

/** Clip-status → color: neutral grayscale ramp, with Apple semantics only for
 * the states that genuinely signal outcome (published = green, failed = red). */
export const CLIP_STATUS_COLOR: Record<string, string> = {
  published: CHART.success, // positive outcome → systemGreen
  approved: CHART.brand, // silver
  scheduled: CHART.warning, // pending → systemOrange
  draft: CHART.sky, // neutral gray
  rejected: CHART.rose, // graphite
  failed: CHART.danger, // systemRed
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
