import { Clock, ExternalLink, Film, Scissors } from 'lucide-react'
import { FadeIn, Stagger, StaggerItem } from '@/components/motion/primitives'
import { CoverImage } from '@/components/media/cover-image'
import type { DashboardClip } from '@/lib/data/clips'
import type { SourceVideo } from '@/types/db'
import { ClipCard } from '../../pipeline/clip-card'

function fmtDuration(s: number | null): string {
  const v = Math.round(Number(s) || 0)
  const m = Math.floor(v / 60)
  const sec = v % 60
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')} دقيقة` : `${v} ثانية`
}

/**
 * The source → clips workflow view: the original video as a top node, a wire
 * trunk down to a branch dot, then the clip cards — each "hanging" from its own
 * connector stub. The visual says: these clips were extracted from this source.
 * Robust across wrapping (each card carries its own connector, so no fragile
 * full-width SVG bus that breaks when the grid reflows).
 */
export function SourceWorkflow({ source, clips }: { source: SourceVideo; clips: DashboardClip[] }) {
  const cover = clips.find((c) => c.thumb_url)?.thumb_url ?? null

  return (
    <div>
      {/* Source node */}
      <FadeIn>
        <div className="card overflow-hidden p-0">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
            <div className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black/70 sm:w-64">
              <CoverImage
                src={cover}
                alt="معاينة الفيديو الأصلي"
                className="h-full w-full object-cover"
                fallback={<Film className="h-9 w-9 text-white/40" />}
              />
            </div>
            <div className="min-w-0 flex-1">
              <span className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold text-brand">
                <Film className="h-3.5 w-3.5" /> الفيديو الأصلي
              </span>
              <h2 className="mb-2 line-clamp-2 text-base font-bold leading-relaxed text-fg">
                {source.title || 'فيديو بدون عنوان'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                {source.duration_s != null && (
                  <span className="inline-flex items-center gap-1" dir="ltr">
                    <Clock className="h-3.5 w-3.5" /> {fmtDuration(source.duration_s)}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Scissors className="h-3.5 w-3.5" /> {clips.length} مقطع
                </span>
                {source.url && (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-brand underline-offset-2 hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> فتح الأصلي
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </FadeIn>

      {/* Wire trunk + branch node */}
      <div className="flex flex-col items-center" aria-hidden>
        <span className="h-8 w-px bg-gradient-to-b from-brand/60 to-brand/25" />
        <span className="h-2.5 w-2.5 rounded-full bg-brand shadow-glow" />
      </div>

      <div className="mb-4 mt-3 flex items-center gap-2">
        <h3 className="text-sm font-bold text-fg">المقاطع المستخرجة</h3>
        <span className="tnum rounded-full bg-white/[0.06] px-2 py-0.5 text-xs text-muted">{clips.length}</span>
      </div>

      {/* Each clip hangs from its own connector stub */}
      <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {clips.map((clip) => (
          <StaggerItem key={clip.id}>
            <div className="relative pt-6">
              <span
                className="pointer-events-none absolute left-1/2 top-0 h-6 w-px -translate-x-1/2 bg-gradient-to-b from-brand/45 to-transparent"
                aria-hidden
              />
              <span
                className="pointer-events-none absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-brand/70"
                aria-hidden
              />
              <ClipCard clip={clip} />
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  )
}
