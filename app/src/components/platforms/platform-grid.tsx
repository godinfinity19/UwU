'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpLeft, ChartNoAxesCombined, CheckCircle2, X, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PLATFORM_ORDER, PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { ConnectionState, PlatformId, PlatformStatus } from '@/lib/platforms/types'
import { PlatformIcon } from './platform-icons'
import { PlatformDrawer } from './platform-drawer'

const STATUS_POLL_MS = 15000

/** Friendly Arabic message per OAuth-callback failure reason. */
const OAUTH_ERROR_AR: Record<string, string> = {
  app_credentials_missing: 'أدخل Client ID و Secret الأول من «إعدادات المطوّر».',
  denied: 'أُلغي تسجيل الدخول من صفحة المنصة.',
  state_mismatch: 'فشل الربط — جرّب تاني.',
  pkce_missing: 'فشل الربط — جرّب تاني.',
  exchange_failed: 'فشل الربط — جرّب تاني.',
  unknown_platform: 'منصة غير معروفة.',
}

function platformLabel(platform: string): string {
  return (PLATFORM_REGISTRY as Record<string, { labelAr: string }>)[platform]?.labelAr ?? platform
}

type Toast = { ok: boolean; text: string }

/**
 * Reads ?oauth_ok / ?oauth_error+reason left by the OAuth callback, surfaces an
 * overlay banner, then strips the params so a refresh won't re-show it.
 */
function useOAuthToast(): { toast: Toast | null; dismiss: () => void } {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const [toast, setToast] = useState<Toast | null>(null)

  const ok = searchParams.get('oauth_ok')
  const err = searchParams.get('oauth_error')
  const reason = searchParams.get('reason')

  useEffect(() => {
    if (!ok && !err) return
    if (ok) {
      setToast({ ok: true, text: `تم ربط ${platformLabel(ok)} ✅` })
    } else if (err) {
      const text = (reason && OAUTH_ERROR_AR[reason]) || 'فشل الربط — جرّب تاني.'
      setToast({ ok: false, text: `${platformLabel(err)}: ${text}` })
    }
    router.replace(pathname, { scroll: false }) // clear params, keep scroll
  }, [ok, err, reason, router, pathname])

  return { toast, dismiss: () => setToast(null) }
}

/**
 * Result banner for a just-finished OAuth round-trip. It floats above the grid,
 * so it uses the overlay surface; the outcome reads as a small icon plus an
 * AA-safe text tone — never a coloured border or fill.
 */
function OAuthToast({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className={cn(
        'overlay-glass mb-4 flex items-center gap-2.5 rounded-card px-4 py-3 text-sm',
        toast.ok ? 'text-success' : 'text-danger',
      )}
    >
      {toast.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
      <span className="flex-1">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="إغلاق"
        className="-me-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-card2 hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </motion.div>
  )
}

/** Connection state reads as a vivid dot beside quiet, AA-safe text. */
const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success-fill', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning-fill', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger-fill', text: 'text-danger' },
}

function useLiveStatuses(initial: PlatformStatus[]) {
  const [statuses, setStatuses] = useState(initial)
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/connections/status', { cache: 'no-store' })
      if (!res.ok) return
      const body = (await res.json()) as { statuses?: PlatformStatus[] }
      if (Array.isArray(body.statuses)) setStatuses(body.statuses)
    } catch {
      /* keep last-known statuses on transient failures */
    }
  }, [])
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, STATUS_POLL_MS)
    return () => clearInterval(id)
  }, [load])
  return { statuses, refresh: load }
}

/**
 * Platform tile: a hairline card whose whole surface opens the detail
 * slide-over. The logo sits on a neutral pearl chip — a platform's brand colour
 * belongs to its glyph, never to a fill behind it or to the card's border.
 */
function PlatformTile({
  id,
  status,
  onOpen,
}: {
  id: PlatformId
  status: PlatformStatus
  onOpen: () => void
}) {
  const meta = PLATFORM_REGISTRY[id]
  const state = STATE_META[status.state]
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card group block w-full p-6 text-start transition-colors hover:bg-card2"
    >
      <div className="flex items-center gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-card2 text-fg">
          <PlatformIcon platform={id} className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-base font-semibold text-fg">{meta.labelAr}</span>
            <span className={cn('inline-flex items-center gap-1.5 text-xs', state.text)}>
              <span
                aria-hidden
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  state.dot,
                  status.state === 'connected' && 'animate-pulse',
                )}
              />
              {state.label}
            </span>
          </div>
          <span className="mt-1 block truncate text-sm text-muted">{meta.descriptionAr}</span>
        </div>
        <ArrowUpLeft className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-brand" />
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-divider pt-4">
        <span className="inline-flex items-center gap-1.5 text-sm text-muted">
          {meta.hasInsights ? (
            <>
              <ChartNoAxesCombined className="h-4 w-4 shrink-0 text-brand" />
              تحليلات وأفضل أوقات النشر
            </>
          ) : (
            'ربط يدوي بالمفاتيح'
          )}
        </span>
        <span className="shrink-0 text-sm text-brand">فتح</span>
      </div>
    </button>
  )
}

/** The platform containers grid + a detail slide-over (one open at a time). */
export function PlatformGrid({ initialStatuses }: { initialStatuses: PlatformStatus[] }) {
  const { statuses, refresh } = useLiveStatuses(initialStatuses)
  const { toast, dismiss } = useOAuthToast()
  const [active, setActive] = useState<PlatformId | null>(null)
  const byId = new Map(statuses.map((s) => [s.id, s]))

  // A fresh OAuth connect just changed the vault — pull the new statuses now.
  useEffect(() => {
    if (toast?.ok) refresh()
  }, [toast, refresh])

  const activeStatus: PlatformStatus | null = active
    ? byId.get(active) ?? { id: active, state: 'disconnected', setKeys: [], missingKeys: [], noteAr: null }
    : null

  return (
    <>
      <AnimatePresence>
        {toast && <OAuthToast toast={toast} onDismiss={dismiss} />}
      </AnimatePresence>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PLATFORM_ORDER.map((id) => {
          const status: PlatformStatus =
            byId.get(id) ?? { id, state: 'disconnected', setKeys: [], missingKeys: [], noteAr: null }
          return (
            <PlatformTile
              key={id}
              id={id}
              status={status}
              onOpen={() => setActive(id)}
            />
          )
        })}
      </div>

      <PlatformDrawer platformId={active} status={activeStatus} onClose={() => setActive(null)} />
    </>
  )
}
