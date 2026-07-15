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
 * Reads ?oauth_ok / ?oauth_error+reason left by the OAuth callback, surfaces a
 * glassy banner, then strips the params so a refresh won't re-show it.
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

function OAuthToast({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className={cn(
        'overlay-glass mb-3 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold',
        toast.ok ? 'border-success/30 text-success' : 'border-danger/30 text-danger',
      )}
    >
      {toast.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
      <span className="flex-1">{toast.text}</span>
      <button type="button" onClick={onDismiss} aria-label="إغلاق" className="text-muted hover:text-fg">
        <X className="h-3.5 w-3.5" />
      </button>
    </motion.div>
  )
}

const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted/60', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger', text: 'text-danger' },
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

/** Compact, chic platform tile. The whole card opens the detail slide-over. */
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
    <button type="button" onClick={onOpen} className="card group block w-full p-4 text-start">
      <div className="flex items-center gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-card ring-1 ring-inset ring-white/10"
          style={{ backgroundColor: meta.brandColor }}
        >
          <PlatformIcon platform={id} className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-fg">{meta.labelAr}</span>
            <span className={cn('inline-flex items-center gap-1 text-[10px] font-semibold', state.text)}>
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  state.dot,
                  status.state === 'connected' && 'animate-pulse',
                )}
              />
              {state.label}
            </span>
          </div>
          <span className="mt-0.5 block truncate text-[11px] text-muted">{meta.descriptionAr}</span>
        </div>
        <ArrowUpLeft className="h-4 w-4 shrink-0 text-muted transition-transform duration-300 group-hover:-translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand" />
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-3">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
          {meta.hasInsights ? (
            <>
              <ChartNoAxesCombined className="h-3.5 w-3.5 text-brand" />
              تحليلات وأفضل أوقات النشر
            </>
          ) : (
            'ربط يدوي بالمفاتيح'
          )}
        </span>
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-fg ring-1 ring-inset ring-border transition group-hover:bg-brand-soft group-hover:text-brand">
          فتح
        </span>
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
