'use client'

import { useEffect } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import { Loader2, Save, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DashboardClip } from '@/lib/data/clips'
import { saveClipMetadata } from '@/app/(dashboard)/pipeline/actions'

function SaveButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop flex min-h-[44px] w-full items-center justify-center gap-2 px-6 py-3 text-base"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      حفظ التعديلات
    </button>
  )
}

/**
 * Edit a clip's title / caption / hashtags (the clip-level defaults the publish
 * modal seeds from; per-platform overrides still happen at publish time). Thumbnail
 * replacement is intentionally out for now — a custom thumb would be auto-deleted by
 * the 10-day R2 lifecycle, so it waits on the retention decision.
 */
export function ClipEditModal({ clip, onClose }: { clip: DashboardClip; onClose: () => void }) {
  const [state, action] = useFormState(saveClipMetadata, null)

  // Close shortly after a successful save (the server action revalidates the list).
  useEffect(() => {
    if (!state?.ok) return
    const t = setTimeout(onClose, 800)
    return () => clearTimeout(t)
  }, [state, onClose])

  // ESC to close + body scroll lock (matches the publish modal).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal
      aria-labelledby="clip-edit-title"
    >
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />

      {/* A layer that opens OVER content: .overlay-glass is Vision UI's menu
          gradient and carries the overlay shadow, and .ring-gradient adds the
          system's glowing hairline — so no shadow or border utility belongs here. */}
      <div className="overlay-glass ring-gradient relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:m-3 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-border/50 p-6">
          <h3 id="clip-edit-title" className="font-display text-lg font-semibold text-fg">
            تعديل المقطع
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-brand/15 hover:text-brand"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form action={action} className="flex-1 space-y-5 overflow-y-auto p-6">
          <input type="hidden" name="id" value={clip.id} />
          <div>
            <label htmlFor="clip-title" className="label-base">
              العنوان
            </label>
            <input
              id="clip-title"
              name="title"
              defaultValue={clip.title ?? ''}
              placeholder="عنوان المقطع"
              className="input-base w-full"
            />
          </div>
          <div>
            <label htmlFor="clip-caption" className="label-base">
              الوصف / الكابشن
            </label>
            <textarea
              id="clip-caption"
              name="caption"
              defaultValue={clip.caption ?? ''}
              rows={4}
              placeholder="وصف المقطع…"
              className="input-base w-full resize-y"
            />
          </div>
          <div>
            <label htmlFor="clip-hashtags" className="label-base">
              الهاشتاجات
            </label>
            <input
              id="clip-hashtags"
              name="hashtags"
              defaultValue={(clip.hashtags ?? []).map((h) => `#${h}`).join(' ')}
              placeholder="#reels #viral"
              dir="ltr"
              className="input-base ltr w-full"
            />
            <p className="mt-2 text-sm text-muted">افصل بينها بمسافة أو فاصلة — علامة # اختيارية.</p>
          </div>

          {state && (
            <p className={cn('text-sm', state.ok ? 'text-success' : 'text-danger')}>{state.message}</p>
          )}

          <SaveButton />
        </form>
      </div>
    </div>
  )
}
