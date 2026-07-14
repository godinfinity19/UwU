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

function RankBadge({ rank }: { rank: number }) {
  if (rank <= 3) {
    return (
      <span className="gradient-brand tnum flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold text-white shadow-glow">
        {rank}
      </span>
    )
  }
  return (
    <span className="tnum flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.04] text-xs font-semibold text-muted ring-1 ring-inset ring-white/10">
      {rank}
    </span>
  )
}

/** Dark ranking table of the highest-virality clips. Pure presentational. */
export function TopClipsTable({ rows }: { rows: TopClipRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-sm">
        <thead>
          <tr className="text-xs font-medium text-muted">
            <th className="w-10 py-2 text-start font-medium">#</th>
            <th className="py-2 text-start font-medium">المقطع</th>
            <th className="py-2 text-start font-medium">المدة</th>
            <th className="py-2 text-start font-medium">الحالة</th>
            <th className="py-2 text-end font-medium">قابلية الانتشار</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="border-t border-border transition-colors hover:bg-white/5"
            >
              <td className="py-3 pe-2">
                <RankBadge rank={row.rank} />
              </td>
              <td className="max-w-[240px] py-3 pe-3">
                {row.href ? (
                  <Link
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 truncate font-medium text-fg transition-colors hover:text-brand"
                  >
                    <span className="truncate">{row.title}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted transition-colors group-hover:text-brand" />
                  </Link>
                ) : (
                  <span className="block truncate font-medium text-fg">{row.title}</span>
                )}
              </td>
              <td className="py-3 pe-3">
                <span className="ltr tnum text-muted">{row.durationLabel}</span>
              </td>
              <td className="py-3 pe-3">
                <Badge tone={row.statusTone}>{row.statusLabel}</Badge>
              </td>
              <td className="py-3 text-end">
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
