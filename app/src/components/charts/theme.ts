/**
 * Shared chart theme — one source of truth for the dark "fintech" data-viz look.
 * recharts needs concrete color strings (it can't read CSS variables), so these
 * mirror the dark tokens in globals.css. Keep them in sync if the palette moves.
 */

export const CHART = {
  brand: '#8B5CF6', // Figma violet (--brand)
  brandLight: '#A78BFA', // brighter violet for gradient tops
  violet: '#7C3AED', // deeper violet companion
  sky: '#3E7BFA', // Figma badge blue (--brand-3)
  cyan: '#22D3EE',
  teal: '#2DD4A8',
  rose: '#F472B6',
  success: '#2DD4A8',
  warning: '#FBBF24',
  danger: '#FB6E5B',
  slate: '#94A3B8',
  grid: 'rgb(255 255 255 / 0.05)',
  axis: '#A49BC8',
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

/** Clip-status → color (vibrant, multi-hue like the reference donut). */
export const CLIP_STATUS_COLOR: Record<string, string> = {
  published: CHART.teal,
  approved: CHART.brand,
  scheduled: CHART.warning,
  draft: CHART.violet,
  rejected: CHART.slate,
  failed: CHART.danger,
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
