'use client'

import { useMemo, useState } from 'react'
import { LibraryBig } from 'lucide-react'
import { EmptyState } from '@/components/ui'
import { Stagger, StaggerItem } from '@/components/motion/primitives'
import type { DashboardClip } from '@/lib/data/clips'
import type { ClipStatus } from '@/types/db'
import { ClipCard } from '../pipeline/clip-card'

/**
 * The YouTube-Studio-style library: every clip ever produced, filterable by
 * where it ended up. Filtering is client-side — the whole list is already on the
 * page (≤100 clips), so tabs must respond instantly, not round-trip.
 */

type FilterId = 'all' | ClipStatus

/** Tab order mirrors the clip's life: everything → live → in review → out. */
const FILTERS: ReadonlyArray<{ id: FilterId; labelAr: string }> = [
  { id: 'all', labelAr: 'الكل' },
  { id: 'published', labelAr: 'منشور' },
  { id: 'scheduled', labelAr: 'جارٍ الرفع' },
  { id: 'approved', labelAr: 'معتمد' },
  { id: 'draft', labelAr: 'مسودة' },
  { id: 'rejected', labelAr: 'مرفوض' },
]

const EMPTY_BY_FILTER: Record<FilterId, string> = {
  all: 'لسه مفيش أي محتوى — شغّل خط الإنتاج الأول.',
  published: 'مفيش حاجة اتنشرت لسه.',
  scheduled: 'مفيش رفع شغّال دلوقتي.',
  approved: 'مفيش مقاطع معتمدة مستنية النشر.',
  draft: 'مفيش مسودات مستنية المراجعة.',
  rejected: 'مفيش مقاطع مرفوضة.',
  failed: 'مفيش مقاطع فاشلة.',
}

export function ContentLibrary({ clips }: { clips: DashboardClip[] }) {
  const [filter, setFilter] = useState<FilterId>('all')

  const counts = useMemo(() => {
    const byStatus = new Map<string, number>()
    for (const c of clips) byStatus.set(c.status, (byStatus.get(c.status) ?? 0) + 1)
    return byStatus
  }, [clips])

  const visible = filter === 'all' ? clips : clips.filter((c) => c.status === filter)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="فلترة المحتوى">
        {FILTERS.map((f) => {
          const count = f.id === 'all' ? clips.length : (counts.get(f.id) ?? 0)
          const active = filter === f.id
          // Hide empty tabs (except الكل) so the bar only offers real choices.
          if (f.id !== 'all' && count === 0) return null
          return (
            <button
              key={f.id}
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-fg text-bg shadow-glow'
                  : 'bg-white/[0.06] text-muted hover:bg-white/[0.1] hover:text-fg'
              }`}
            >
              {f.labelAr}
              <span className={`tnum text-xs ${active ? 'opacity-70' : 'opacity-50'}`}>{count}</span>
            </button>
          )
        })}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<LibraryBig className="h-10 w-10" />}
          title="مفيش نتائج هنا"
          description={EMPTY_BY_FILTER[filter]}
        />
      ) : (
        <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((clip) => (
            <StaggerItem key={clip.id}>
              <ClipCard clip={clip} />
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </div>
  )
}
