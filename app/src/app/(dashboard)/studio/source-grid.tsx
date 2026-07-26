import Link from 'next/link'
import { ArrowUpLeft, CheckCircle2, Film, Loader2, Scissors } from 'lucide-react'
import { Stagger, StaggerItem } from '@/components/motion/primitives'
import { CoverImage } from '@/components/media/cover-image'
import type { SourceSummary } from '@/lib/data/sources'

/** Short Arabic (Egypt) date; falls back to empty on a bad value. */
function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })
  } catch {
    return ''
  }
}

/**
 * A source video reads as product photography on a plain hairline card: the
 * cover carries THE shadow, the card carries none, and 24px of padding keeps
 * the chrome off the image. Hover is colour only — no lift, no zoom.
 */
function SourceCard({ source }: { source: SourceSummary }) {
  const done = source.status === 'done'
  return (
    <Link
      href={`/studio/${source.id}`}
      className="card group flex flex-col p-6 transition-colors hover:border-brand/40"
    >
      {/* 16:9 cover (the original is landscape) — the card's "product shot" */}
      <div className="shadow-product relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black/80">
        <CoverImage
          src={source.cover_url}
          alt="معاينة الفيديو"
          className="h-full w-full object-cover"
          fallback={<Film className="h-9 w-9 text-white/40" />}
        />
        {/* Scrim chips OVER media: the sanctioned exception to the flat-surface rule. */}
        <span className="absolute bottom-3 start-3 inline-flex items-center gap-1.5 rounded-pill bg-black/60 px-3 py-1 text-xs text-white">
          <Scissors className="h-3.5 w-3.5" /> {source.clip_count} مقطع
        </span>
        {/* Status = a coloured dot beside quiet text, never a coloured fill. */}
        <span className="absolute end-3 top-3 inline-flex items-center gap-1.5 rounded-pill bg-black/60 px-3 py-1 text-xs text-white">
          {done ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-success-fill" />
          ) : (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-warning-fill" />
          )}
          {done ? 'جاهز' : 'جاري المعالجة'}
        </span>
      </div>

      <div className="flex flex-1 flex-col pt-6">
        <h3 className="mb-4 line-clamp-2 text-base font-semibold leading-relaxed text-fg">
          {source.title || 'فيديو بدون عنوان'}
        </h3>
        <div className="mt-auto flex items-center justify-between border-t border-border pt-4 text-sm text-muted">
          <span>{fmtDate(source.created_at)}</span>
          <span className="inline-flex items-center gap-3">
            {source.published_count > 0 && (
              <span className="inline-flex items-center gap-1.5 text-success">
                <CheckCircle2 className="h-4 w-4" /> {source.published_count} منشور
              </span>
            )}
            <ArrowUpLeft className="h-4 w-4 transition-colors group-hover:text-brand" />
          </span>
        </div>
      </div>
    </Link>
  )
}

/** Grid of original videos (the studio home). */
export function SourceGrid({ sources }: { sources: SourceSummary[] }) {
  return (
    <Stagger className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
      {sources.map((source) => (
        <StaggerItem key={source.id}>
          <SourceCard source={source} />
        </StaggerItem>
      ))}
    </Stagger>
  )
}
