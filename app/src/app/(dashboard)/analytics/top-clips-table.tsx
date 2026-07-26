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
 * Rank marker. The podium (1–3) is marked the way the system marks any
 * selection — a 2px Action Blue border and Action Blue text, never a filled
 * badge — so it stays legible on both themes.
 */
function RankBadge({ rank }: { rank: number }) {
  const podium = rank <= 3
  return (
    <span
      className={
        podium
          ? 'tnum flex h-8 w-8 items-center justify-center rounded-full border-2 border-brand text-sm font-semibold text-brand'
          : 'tnum flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card2 text-sm text-muted'
      }
    >
      {rank}
    </span>
  )
}

/**
 * Ranking table of the highest-virality clips. Pure presentational: hairline row
 * separators, 14px type, generous row height, numbers in tabular figures, and a
 * hover tint no heavier than the pearl surface.
 */
export function TopClipsTable({ rows }: { rows: TopClipRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-sm">
        <thead>
          <tr className="text-sm text-muted">
            <th className="w-12 pb-3 text-start font-semibold">#</th>
            <th className="pb-3 text-start font-semibold">المقطع</th>
            <th className="pb-3 text-start font-semibold">المدة</th>
            <th className="pb-3 text-start font-semibold">الحالة</th>
            <th className="pb-3 text-end font-semibold">قابلية الانتشار</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border transition-colors hover:bg-card2">
              <td className="py-4 pe-3">
                <RankBadge rank={row.rank} />
              </td>
              <td className="max-w-[240px] py-4 pe-4">
                {row.href ? (
                  <Link
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 truncate font-semibold text-fg transition-colors hover:text-brand"
                  >
                    <span className="truncate">{row.title}</span>
                    <ExternalLink className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-brand" />
                  </Link>
                ) : (
                  <span className="block truncate font-semibold text-fg">{row.title}</span>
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
