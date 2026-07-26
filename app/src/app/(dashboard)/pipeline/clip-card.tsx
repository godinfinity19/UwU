'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { Check, X, RotateCcw, Film, Clock, TrendingUp, Play, ExternalLink, Loader2, MoreVertical, Trash2, Inbox, Pencil } from 'lucide-react'
import { Badge } from '@/components/ui'
import { PlatformIcon } from '@/components/platforms/platform-icons'
import type { ClipStatus, Platform } from '@/types/db'
import type { DashboardClip } from '@/lib/data/clips'
import { PUBLISH_PLATFORM_BY_ID } from '@/lib/publishing/targets'
import { PublishLauncher } from '@/components/publishing/publish-modal'
import { CoverImage } from '@/components/media/cover-image'
import { ClipEditModal } from '@/components/clips/clip-edit-modal'
import { updateClipStatus, deleteClip } from './actions'

const STATUS_META: Record<ClipStatus, { label: string; tone: 'brand' | 'success' | 'danger' | 'warning' | 'muted' }> = {
  draft: { label: 'مسودة', tone: 'brand' },
  approved: { label: 'معتمد', tone: 'success' },
  scheduled: { label: 'مجدول', tone: 'warning' },
  published: { label: 'منشور', tone: 'success' },
  rejected: { label: 'مرفوض', tone: 'danger' },
  failed: { label: 'فشل', tone: 'danger' },
}

/** Brand-colored icons of the platforms a clip has actually been published to. */
function PublishedIcons({ platforms }: { platforms: Platform[] }) {
  return (
    <div className="mb-3 flex items-center gap-1.5">
      <span className="text-[11px] text-muted">نُشر على</span>
      {platforms.map((p) => {
        const meta = PUBLISH_PLATFORM_BY_ID[p]
        return (
          <span
            key={p}
            title={meta.labelAr}
            className="flex h-6 w-6 items-center justify-center rounded-full ring-1 ring-inset ring-border"
            style={{ backgroundColor: meta.brandColor }}
          >
            <PlatformIcon
              platform={p}
              className={`h-3.5 w-3.5 ${meta.darkOnBrand ? 'text-black' : 'text-white'}`}
            />
          </span>
        )
      })}
    </div>
  )
}

function ActionButton({
  action,
  clipId,
  className,
  children,
}: {
  action: 'approve' | 'reject' | 'reset'
  clipId: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <form action={updateClipStatus} className="contents">
      <input type="hidden" name="id" value={clipId} />
      <input type="hidden" name="action" value={action} />
      <PendingButton className={className}>{children}</PendingButton>
    </form>
  )
}

function PendingButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition disabled:opacity-50 ${className}`}
    >
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  )
}

// Publishing is handled by the multi-platform modal (PublishLauncher) below.

const fmtTime = (s: number | null) => {
  const v = Math.round(Number(s) || 0)
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`
}

function ClipMenu({ clip }: { clip: DashboardClip }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        aria-label="خيارات"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/65"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute start-0 top-9 z-20 w-44 overflow-hidden rounded-lg overlay-glass">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              setEditing(true)
            }}
            className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm font-medium text-fg transition hover:bg-card2"
          >
            <Pencil className="h-4 w-4" /> تعديل
          </button>
          <form action={deleteClip}>
            <input type="hidden" name="id" value={clip.id} />
            <button
              type="submit"
              onClick={(e) => {
                if (!confirm('حذف المقطع نهائيًا من الداشبورد والمنصة والسيرفر؟')) e.preventDefault()
              }}
              className="flex w-full items-center gap-2 border-t border-border/60 px-3 py-2.5 text-start text-sm font-medium text-danger transition hover:bg-danger/10"
            >
              <Trash2 className="h-4 w-4" /> حذف نهائي
            </button>
          </form>
        </div>
      )}
      {editing && <ClipEditModal clip={clip} onClose={() => setEditing(false)} />}
    </div>
  )
}

export function ClipCard({ clip }: { clip: DashboardClip }) {
  const meta = STATUS_META[clip.status] ?? STATUS_META.draft
  const score = clip.virality_score != null ? Math.round(Number(clip.virality_score) * 100) : null
  const [playing, setPlaying] = useState(false)
  const [videoGone, setVideoGone] = useState(false)

  return (
    <div className="card flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-glow">
      {/* 9:16 cover image (preview from outside) → plays the video on click */}
      <div className="relative flex aspect-[9/16] max-h-[360px] items-center justify-center overflow-hidden bg-black/90">
        {playing && clip.preview_url && !videoGone ? (
          <video
            src={clip.preview_url}
            poster={clip.thumb_url ?? undefined}
            controls
            autoPlay
            onError={() => setVideoGone(true)}
            className="h-full w-full object-contain"
          />
        ) : videoGone ? (
          // The presigned URL 404'd — the R2 object was auto-deleted by the 10-day
          // lifecycle. Show a clear state instead of a black frame / broken image.
          <div className="flex flex-col items-center gap-2 px-4 text-center text-white/60">
            <Film className="h-8 w-8" />
            <span className="text-xs leading-relaxed">
              المعاينة مش متاحة — الملف المؤقت اتحذف من التخزين بعد ١٠ أيام. اعمل الفيديو تاني لو محتاجه.
            </span>
          </div>
        ) : clip.preview_url ? (
          // Playable whenever there's a video; the thumbnail is just an optional cover.
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group relative block h-full w-full"
            aria-label="تشغيل المقطع"
          >
            <CoverImage
              src={clip.thumb_url}
              alt="معاينة المقطع"
              className="h-full w-full object-cover"
              fallback={
                <span className="flex h-full w-full items-center justify-center bg-black/80">
                  <Film className="h-8 w-8 text-white/25" />
                </span>
              }
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/40">
              <span className="gradient-brand flex h-14 w-14 items-center justify-center rounded-full text-white shadow-glow transition group-hover:scale-110">
                <Play className="h-6 w-6 translate-x-0.5 fill-current" />
              </span>
            </span>
          </button>
        ) : (
          <div className="flex flex-col items-center gap-2 text-white/60">
            <Film className="h-8 w-8" />
            <span className="text-xs">المعاينة تُجهَّز على السيرفر…</span>
          </div>
        )}
        <div className="absolute left-2 top-2 z-10">
          <ClipMenu clip={clip} />
        </div>
        <div className="absolute right-2 top-2">
          <Badge tone={meta.tone}>{meta.label}</Badge>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <p className="mb-2 line-clamp-3 text-sm font-medium leading-relaxed text-fg">
          {clip.caption || 'بدون كابشن'}
        </p>

        {clip.source_title && (
          <p className="mb-3 line-clamp-1 text-xs text-muted">من: {clip.source_title}</p>
        )}

        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1" dir="ltr">
            <Clock className="h-3.5 w-3.5" />
            {fmtTime(clip.start_s)}–{fmtTime(clip.end_s)} ({Math.round(Number(clip.duration_s) || 0)}s)
          </span>
          {score != null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand">
              <TrendingUp className="h-3.5 w-3.5" />
              انتشار {score}%
            </span>
          )}
        </div>

        {clip.published_platforms.length > 0 && (
          <PublishedIcons platforms={clip.published_platforms} />
        )}

        {/* Actions */}
        <div className="mt-auto flex flex-wrap gap-2">
          {/* Draft: publish straight away (the owner reviews as they publish).
              Approve (mark good, publish later) and reject stay available. The
              server still gates the publish atomically. */}
          {clip.status === 'draft' && (
            <>
              <PublishLauncher clip={clip} />
              <ActionButton action="approve" clipId={clip.id} className="border border-border bg-success/10 text-success hover:bg-success/20">
                <Check className="h-4 w-4" /> اعتماد
              </ActionButton>
              <ActionButton action="reject" clipId={clip.id} className="border border-border bg-danger/10 text-danger hover:bg-danger/20">
                <X className="h-4 w-4" /> رفض
              </ActionButton>
            </>
          )}

          {clip.status === 'approved' && (
            <>
              <PublishLauncher clip={clip} />
              <ActionButton action="reset" clipId={clip.id} className="border border-border bg-muted/10 text-muted hover:bg-muted/20">
                <RotateCcw className="h-4 w-4" /> رجوع لمسودة
              </ActionButton>
            </>
          )}

          {clip.status === 'scheduled' && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
                <Loader2 className="h-4 w-4 animate-spin" /> جارٍ الرفع…
              </span>
              <ActionButton action="reset" clipId={clip.id} className="border border-border bg-muted/10 text-muted hover:bg-muted/20">
                <RotateCcw className="h-4 w-4" /> إلغاء
              </ActionButton>
            </>
          )}

          {clip.status === 'published' && clip.post_url && (
            <a
              href={clip.post_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-success/10 px-3 py-2 text-sm font-medium text-success hover:bg-success/20"
            >
              <ExternalLink className="h-4 w-4" />{' '}
              {clip.post_platform
                ? `مشاهدة على ${PUBLISH_PLATFORM_BY_ID[clip.post_platform].labelAr}`
                : 'مشاهدة المنشور'}
            </a>
          )}

          {/* A delivered TikTok inbox upload has no URL to open and NEVER appears
              in Profile > Drafts — it exists only behind Inbox > System
              notifications in the mobile app (verified against TikTok's docs +
              every major scheduler's guides). Name the exact path, because the
              owner searched Drafts and concluded the upload never happened. */}
          {clip.status === 'published' && !clip.post_url && clip.post_platform === 'tiktok' && (
            <p className="rounded-lg bg-success/10 px-3 py-2 text-xs leading-relaxed text-success">
              <Inbox className="ms-0 me-1 inline h-3.5 w-3.5 align-[-2px]" />
              وصل تيك توك ✅ — <strong>مش هتلاقيه في Drafts خالص</strong>. افتح تطبيق الموبايل ←{' '}
              <strong>Inbox</strong> ← <strong>System notifications</strong> ← رسالة من «TikTok Platform» اسمها «Your
              video is ready». دوس عليها وكمّل النشر — ساعتها بس يقدر يتحفظ كمسودة.
            </p>
          )}

          {(clip.status === 'rejected' || clip.status === 'failed') && (
            <ActionButton action="reset" clipId={clip.id} className="border border-border bg-muted/10 text-muted hover:bg-muted/20">
              <RotateCcw className="h-4 w-4" /> استرجاع
            </ActionButton>
          )}
        </div>
      </div>
    </div>
  )
}
