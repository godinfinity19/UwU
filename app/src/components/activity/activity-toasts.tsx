'use client'

import type { ReactElement } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Announcement } from './use-run-announcements'

const EASE_OUT = [0.22, 1, 0.36, 1] as const

/**
 * Floating announcements. They live outside the panel on purpose: a publish that
 * fails while the panel is closed still has to reach the owner instantly.
 * Anchored to the inline start to sit under the header trigger in the RTL shell.
 * `.overlay-glass` is Vision UI's `menu` gradient — the material for anything
 * that floats above content — tinted by the status colour on its hairline and
 * on a small icon well.
 */
export function ActivityToasts({
  toasts,
  onDismiss,
}: {
  toasts: Announcement[]
  onDismiss: (key: string) => void
}): ReactElement {
  return (
    <div
      className="pointer-events-none fixed inset-x-3 top-[72px] z-[60] flex flex-col gap-2 sm:inset-x-auto sm:start-4 sm:w-[340px]"
      role="status"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const isError = toast.tone === 'error'
          return (
            <motion.div
              key={toast.key}
              layout
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className={cn(
                'overlay-glass rounded-card pointer-events-auto flex items-start gap-2.5 overflow-hidden p-4',
                isError ? 'border-danger/50' : 'border-success/50',
              )}
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
                  isError ? 'bg-danger-fill/15 text-danger' : 'bg-success-fill/15 text-success',
                )}
              >
                {isError ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('text-sm font-bold', isError ? 'text-danger' : 'text-fg')}>
                  {toast.title}
                </p>
                {toast.detail && (
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted">
                    {toast.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.key)}
                // 44px hit area (negative margins keep the toast's visual
                // padding unchanged); the glyph stays small.
                className="-me-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-fg"
                aria-label="إغلاق التنبيه"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
