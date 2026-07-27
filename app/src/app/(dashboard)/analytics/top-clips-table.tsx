import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui'

/** One row of the "أفضل المقاطع" ranking — precomputed by the page (server-safe). */
export interface TopClipRow {
  id: string
  rank: number
  title: string
  href: string | null
  durationLabel: string // mm:ss (rendered LTR)
  score: number // virality, 0–100
  statusLabel: string
  statusTone: 'brand' | 'success' | 'warning' | 'danger' | 'muted'
}

/** Virality score → badge tone, so the ranking reads at a glance. */
function scoreTone(score: number): 'success' | 'brand' | 'warning' | 'danger' {
  if (score >= 70) return 'success'
  if (score >= 45) return 'brand'
  if (score >= 25) return 'warning'
  return 'danger'
}

/**
 * Rank marker. The podium (1–3) gets a filled info-gradient disc with the
 * system's glow — Vision UI marks importance with a gradient, not an outline —
 * while the rest sit quietly on the sidenav tile.
 */
function RankBadge({ rank }: { rank: number }) {
  const podium = rank <= 3
  return (
    <span
      className={
        podium
          ? 'bg-gradient-info tnum flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold text-white shadow-glow'
          : 'tnum flex h-8 w-8 items-center justify-center rounded-full bg-card2 text-sm text-muted'
      }
    >
      {rank}
    </span>
  )
}

/**
 * Ranking table of the highest-virality clips. Pure presentational: a quiet 12px
 * muted header (no letter-spacing — the labels are Arabic, a connected script),
 * near-invisible row hairlines, generous row height, tabular figures, and a
 * glass row hover.
 */
export function TopClipsTable({ rows }: { rows: TopClipRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th className="w-12 pb-3 text-start font-medium">#</th>
            <th className="pb-3 text-start font-medium">المقطع</th>
            <th className="pb-3 text-start font-medium">المدة</th>
            <th className="pb-3 text-start font-medium">الحالة</th>
            <th className="pb-3 text-end font-medium">قابلية الانتشار</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="border-t border-border/40 transition-colors hover:bg-card2/60"
            >
              <td className="py-4 pe-3">
                <RankBadge rank={row.rank} />
              </td>
              <td className="max-w-[240px] py-4 pe-4">
                {row.href ? (
                  <Link
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 truncate font-medium text-fg transition-colors hover:text-brand-dark"
                  >
                    <span className="truncate">{row.title}</span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-brand-dark" />
                  </Link>
                ) : (
                  <span className="block truncate font-medium text-fg">{row.title}</span>
                )}
              </td>
              <td className="py-4 pe-4">
                <span className="ltr tnum text-muted">{row.durationLabel}</span>
              </td>
              <td className="py-4 pe-4">
                <Badge tone={row.statusTone}>{row.statusLabel}</Badge>
              </td>
              <td className="py-4 text-end">
                <Badge tone={scoreTone(row.score)}>
                  <span className="tnum">{row.score}%</span>
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
