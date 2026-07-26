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
        <div className="card">
          <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center">
            {/* The source cover is imagery — it gets THE shadow, the card gets none. */}
            <div className="shadow-product relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black/70 sm:w-64">
              <CoverImage
                src={cover}
                alt="معاينة الفيديو الأصلي"
                className="h-full w-full object-cover"
                fallback={<Film className="h-9 w-9 text-white/40" />}
              />
            </div>
            <div className="min-w-0 flex-1">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-pill bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
                <Film className="h-3.5 w-3.5" /> الفيديو الأصلي
              </span>
              <h2 className="mb-3 line-clamp-2 font-display text-lg font-semibold leading-relaxed text-fg">
                {source.title || 'فيديو بدون عنوان'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
                {/* No dir="ltr" on the chip below: it would mirror the icon
                    against the sibling chip and force fmtDuration's Arabic unit
                    into an LTR block. The numeric run reads correctly in RTL. */}
                {source.duration_s != null && (
                  <span className="inline-flex items-center gap-1">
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

      {/* Wire trunk + branch node — a hairline rule and one Action Blue dot */}
      <div className="flex flex-col items-center" aria-hidden>
        <span className="h-10 w-px bg-border" />
        <span className="h-2.5 w-2.5 rounded-full bg-brand" />
      </div>

      <div className="mb-6 mt-5 flex items-center gap-3">
        <h3 className="font-display text-lg font-semibold text-fg">المقاطع المستخرجة</h3>
        <span className="tnum rounded-pill border border-border bg-card px-3 py-1 text-sm text-muted">
          {clips.length}
        </span>
      </div>

      {/* Each clip hangs from its own connector stub */}
      <Stagger className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {clips.map((clip) => (
          <StaggerItem key={clip.id}>
            <div className="relative pt-6">
              <span
                className="pointer-events-none absolute left-1/2 top-0 h-6 w-px -translate-x-1/2 bg-border"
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
