'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChartNoAxesCombined, KeyRound, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { ConnectionState, PlatformId, PlatformStatus } from '@/lib/platforms/types'
import { PlatformIcon } from './platform-icons'
import { InsightsPanel } from './insights-panel'
import { ManualConnectForm } from './manual-connect-form'
import { OAuthConnect, isOAuthPlatform } from './oauth-connect'

const EASE = [0.22, 1, 0.36, 1] as const

/** Connection state reads as a vivid dot beside quiet, AA-safe text. */
const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success-fill', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning-fill', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger-fill', text: 'text-danger' },
}

type Tab = 'insights' | 'connect'

/**
 * Slide-over panel that opens a single platform's details — analytics + manual
 * connect — in a focused, scrollable surface instead of expanding the grid
 * inline. It floats above content, so it rides on the overlay surface (the one
 * place a shadow is allowed besides product imagery). Anchored to the physical
 * inline-end (left, in this RTL app) so it never collides with the right-side
 * sidebar.
 */
export function PlatformDrawer({
  platformId,
  status,
  onClose,
}: {
  platformId: PlatformId | null
  status: PlatformStatus | null
  onClose: () => void
}) {
  const open = platformId != null
  const [tab, setTab] = useState<Tab>('insights')
  const meta = platformId ? PLATFORM_REGISTRY[platformId] : null
  const connected = status?.state === 'connected'
  const showInsightsTab = meta?.hasInsights ?? false
  const isOAuth = platformId != null && isOAuthPlatform(platformId)

  // Land on the most useful tab for this platform's current state.
  useEffect(() => {
    if (!meta) return
    setTab(meta.hasInsights && connected ? 'insights' : 'connect')
  }, [platformId, connected, meta])

  // ESC to close + body scroll lock while open.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && meta && platformId && status && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-black/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />

          <motion.aside
            // `end-0` is the logical form of the old `left-0` in this RTL app,
            // so the x:'-101%' slide is unchanged — but the radius belongs on
            // the visible INNER edge (`s`), not the one flush to the viewport.
            className="overlay-glass absolute inset-y-0 end-0 flex w-full max-w-md flex-col overflow-hidden rounded-s-card sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-card"
            initial={{ x: '-101%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '-101%', opacity: 0.6 }}
            transition={{ duration: 0.4, ease: EASE }}
          >
            {/* Header — neutral pearl chip behind the mark; brand colour never
                becomes a fill or a border here. */}
            <div className="flex items-center gap-4 border-b border-divider p-5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-card2 text-fg">
                <PlatformIcon platform={platformId} className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-fg">{meta.labelAr}</p>
                <span
                  className={cn(
                    'mt-1 inline-flex items-center gap-1.5 text-xs',
                    STATE_META[status.state].text,
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      STATE_META[status.state].dot,
                      connected && 'animate-pulse',
                    )}
                  />
                  {STATE_META[status.state].label}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق"
                className="hover-lift flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-card2 hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 px-5 pt-4">
              {showInsightsTab && (
                <TabButton active={tab === 'insights'} onClick={() => setTab('insights')}>
                  <ChartNoAxesCombined className="h-4 w-4" /> التحليلات
                </TabButton>
              )}
              <TabButton active={tab === 'connect'} onClick={() => setTab('connect')}>
                <KeyRound className="h-4 w-4" /> {isOAuth ? 'تسجيل الدخول' : 'الربط اليدوي'}
              </TabButton>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {status.noteAr && (
                <p className="mb-4 flex items-start gap-2.5 rounded-md border border-border bg-card2 px-4 py-3 text-sm leading-relaxed text-muted-strong">
                  <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warning-fill" />
                  {status.noteAr}
                </p>
              )}

              {tab === 'insights' ? (
                showInsightsTab && connected ? (
                  <InsightsPanel platform={platformId} />
                ) : (
                  <p className="rounded-card border border-dashed border-border bg-card2 px-6 py-16 text-center text-sm text-muted">
                    اربط المنصة بالمفاتيح عشان تشوف التحليلات وأفضل أوقات النشر.
                  </p>
                )
              ) : isOAuthPlatform(platformId) ? (
                <OAuthConnect platformId={platformId} meta={meta} status={status} />
              ) : (
                <div className="space-y-4">
                  <ManualConnectForm meta={meta} status={status} />
                  <p className="text-xs leading-relaxed text-muted">
                    كل المفاتيح بتتخزّن مشفّرة في الخزنة — ومش بتتعرض تاني بعد الحفظ.
                  </p>
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  )
}

/** Segmented cell: selection is a 2px Action Blue border, never a filled pill. */
function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-selected={active}
      className={cn(
        'chip inline-flex min-h-11 flex-1 items-center justify-center gap-1.5',
        active ? 'text-brand' : 'text-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}
