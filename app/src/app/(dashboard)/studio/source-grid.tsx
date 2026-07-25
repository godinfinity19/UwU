import Link from 'next/link'
import { ArrowUpLeft, CheckCircle2, Film, Loader2, Scissors } from 'lucide-react'
import { Stagger, StaggerItem } from '@/components/motion/primitives'
import type { SourceSummary } from '@/lib/data/sources'

/** Cairo-ish short date; falls back to empty on a bad value. */
function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })
  } catch {
    return ''
  }
}

function SourceCard({ source }: { source: SourceSummary }) {
  const done = source.status === 'done'
  return (
    <Link
      href={`/studio/${source.id}`}
      className="card group flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-glow"
    >
      {/* 16:9 cover (the original is landscape) */}
      <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-black/80">
        {source.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={source.cover_url} alt="معاينة الفيديو" className="h-full w-full object-cover" />
        ) : (
          <Film className="h-9 w-9 text-white/40" />
        )}
        <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          <Scissors className="h-3 w-3" /> {source.clip_count} مقطع
        </span>
        <span
          className={`absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
            done ? 'bg-success/20 text-success' : 'bg-warning/20 text-warning'
          }`}
        >
          {done ? <CheckCircle2 className="h-3 w-3" /> : <Loader2 className="h-3 w-3 animate-spin" />}
          {done ? 'جاهز' : 'جاري المعالجة'}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="mb-2 line-clamp-2 text-sm font-semibold leading-relaxed text-fg">
          {source.title || 'فيديو بدون عنوان'}
        </h3>
        <div className="mt-auto flex items-center justify-between border-t border-border/70 pt-3 text-[11px] text-muted">
          <span>{fmtDate(source.created_at)}</span>
          <span className="inline-flex items-center gap-2">
            {source.published_count > 0 && (
              <span className="inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> {source.published_count} منشور
              </span>
            )}
            <ArrowUpLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand" />
          </span>
        </div>
      </div>
    </Link>
  )
}

/** Grid of original videos (the studio home). */
export function SourceGrid({ sources }: { sources: SourceSummary[] }) {
  return (
    <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {sources.map((source) => (
        <StaggerItem key={source.id}>
          <SourceCard source={source} />
        </StaggerItem>
      ))}
    </Stagger>
  )
}
