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
              initial={{ opacity: 0, y: -12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              className={cn(
                'overlay-glass pointer-events-auto flex items-start gap-2 overflow-hidden rounded-xl border p-3 shadow-pop',
                isError ? 'border-danger/30' : 'border-success/30',
              )}
            >
              <span className={cn('mt-px shrink-0', isError ? 'text-danger' : 'text-success')}>
                {isError ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn('text-xs font-bold', isError ? 'text-danger' : 'text-fg')}>
                  {toast.title}
                </p>
                {toast.detail && (
                  <p className="mt-0.5 line-clamp-3 text-[10px] leading-relaxed text-muted">
                    {toast.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.key)}
                className="-me-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-white/5 hover:text-fg"
                aria-label="إغلاق التنبيه"
              >
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
