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

/** Connection state reads as a glowing dot beside quiet, AA-safe text. */
const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success-fill ring-2 ring-success-fill/25', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning-fill ring-2 ring-warning-fill/25', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted ring-2 ring-muted/20', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger-fill ring-2 ring-danger-fill/25', text: 'text-danger' },
}

type Tab = 'insights' | 'connect'

/**
 * Slide-over panel that opens a single platform's details — analytics + manual
 * connect — in a focused, scrollable surface instead of expanding the grid
 * inline. It floats above content, so it rides the `menu` gradient every other
 * floating layer uses, with the system's wide overlay shadow. Anchored to the
 * physical inline-end (left, in this RTL app) so it never collides with the
 * right-side sidebar.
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
            className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={meta.labelAr}
            /*
              CENTRED, not anchored to an edge.

              It was a side sheet pinned to the inline-end at `max-w-md`, which
              gave a panel carrying charts, a credentials form and a connection
              state about 28rem to do it in — so everything inside was compressed
              against one edge of a mostly-empty screen. A platform's details are
              the whole subject while they are open; the shape should say so.

              `inset-0 m-auto` with a fixed width and a capped height is the
              centring that survives RTL, because it names no side at all.
            */
            className="overlay-glass absolute inset-0 m-auto flex max-h-[min(88vh,820px)] w-[min(94vw,760px)] flex-col overflow-hidden rounded-card"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            {/* Header — the mark sits in the same info-gradient icon well as on
                the grid tile; the platform's own colour stays in its glyph. */}
            <div className="flex items-center gap-4 border-b border-divider/25 p-5">
              <span className="bg-gradient-info flex h-12 w-12 shrink-0 items-center justify-center rounded-button text-white shadow-sm">
                <PlatformIcon platform={platformId} className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-base font-medium text-fg">{meta.labelAr}</p>
                <span
                  className={cn(
                    'mt-1 inline-flex items-center gap-2 text-xs',
                    STATE_META[status.state].text,
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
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
                {/*
                  The label follows the STATE, not the platform kind.

                  It was hard-coded to «تسجيل الدخول» for every OAuth platform,
                  so a page that was connected and publishing still had a tab
                  telling its owner to sign in — the tab is about the connection,
                  and once the connection exists "sign in" is the wrong noun for
                  what is behind it (an account, and a way to disconnect).
                */}
                <KeyRound className="h-4 w-4" />{' '}
                {connected ? 'الاتصال' : isOAuth ? 'تسجيل الدخول' : 'الربط اليدوي'}
              </TabButton>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {status.noteAr && (
                <p className="mb-4 flex items-start gap-2.5 rounded-xl border border-border/60 bg-card2/70 px-4 py-3 text-sm leading-relaxed text-muted-strong">
                  <span
                    aria-hidden
                    className="mt-2 h-2 w-2 shrink-0 rounded-full bg-warning-fill ring-2 ring-warning-fill/25"
                  />
                  {status.noteAr}
                </p>
              )}

              {tab === 'insights' ? (
                showInsightsTab && connected ? (
                  <InsightsPanel platform={platformId} />
                ) : (
                  <p className="rounded-card border border-dashed border-border/70 bg-card2/40 px-6 py-16 text-center text-sm text-muted">
                    اربط المنصة بالمفاتيح لعرض التحليلات وأفضل أوقات النشر.
                  </p>
                )
              ) : isOAuthPlatform(platformId) ? (
                <OAuthConnect platformId={platformId} meta={meta} status={status} />
              ) : (
                <div className="space-y-4">
                  <ManualConnectForm meta={meta} status={status} />
                  <p className="text-xs leading-relaxed text-muted">
                    كل المفاتيح تُخزَّن مشفّرة في الخزنة — ولا تُعرض مرة أخرى بعد الحفظ.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

/** Segmented cell: `.chip` fills with the info gradient when selected. */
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
        !active && 'text-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  )
}
