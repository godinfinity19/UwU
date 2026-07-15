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

const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted/60', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger', text: 'text-danger' },
}

type Tab = 'insights' | 'connect'

/**
 * Slide-over panel that opens a single platform's details — analytics + manual
 * connect — in a focused, scrollable surface instead of expanding the grid
 * inline. Anchored to the physical inline-end (left, in this RTL app) so it
 * never collides with the right-side sidebar.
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
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />

          <motion.aside
            className="overlay-glass absolute inset-y-0 left-0 flex w-full max-w-md flex-col overflow-hidden rounded-e-[1.5rem] border-e border-white/10 shadow-pop sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-[1.5rem] sm:border"
            initial={{ x: '-101%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '-101%', opacity: 0.6 }}
            transition={{ duration: 0.4, ease: EASE }}
          >
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-border/70 p-4">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-card ring-1 ring-inset ring-white/10"
                style={{ backgroundColor: meta.brandColor }}
              >
                <PlatformIcon platform={platformId} className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-fg">{meta.labelAr}</p>
                <span
                  className={cn(
                    'mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold',
                    STATE_META[status.state].text,
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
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
                className="hover-lift flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-white/5 hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 px-4 pt-3">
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
            <div className="flex-1 overflow-y-auto p-4">
              {status.noteAr && (
                <p className="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-[11px] font-medium text-warning">
                  {status.noteAr}
                </p>
              )}

              {tab === 'insights' ? (
                showInsightsTab && connected ? (
                  <InsightsPanel platform={platformId} />
                ) : (
                  <p className="rounded-xl border border-dashed border-border bg-white/5 px-4 py-10 text-center text-xs text-muted">
                    اربط المنصة بالمفاتيح عشان تشوف التحليلات وأفضل أوقات النشر.
                  </p>
                )
              ) : isOAuthPlatform(platformId) ? (
                <OAuthConnect platformId={platformId} meta={meta} status={status} />
              ) : (
                <div className="space-y-3">
                  <ManualConnectForm meta={meta} status={status} />
                  <p className="text-[10px] leading-relaxed text-muted">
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
      className={cn(
        'hover-lift inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold',
        active
          ? 'border-brand/40 bg-brand-soft text-brand'
          : 'border-border input-glass text-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}
