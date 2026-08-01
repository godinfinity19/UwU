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
  app_credentials_missing:
    'لم يبدأ تسجيل الدخول أصلًا — أدخل المعرّف والسرّ معًا من «إعدادات المطوّر»؛ أحدهما وحده لا يكفي.',
  denied: 'أُلغي الإذن من شاشة المنصة. لم يتغيّر شيء.',
  state_mismatch: 'انتهت مهلة التحقق (١٠ دقائق) أو اكتملت في نافذة أخرى. ابدأ من نفس التبويب.',
  pkce_missing: 'فُقد مفتاح التحقق أثناء التنقّل. ابدأ من جديد.',
  /* The single most useful sentence on this page: this failure is almost always
     a redirect URI that is not registered character-for-character. */
  exchange_failed: 'المنصة رفضت التبادل — الغالب أن رابط العودة غير مسجّل حرفيًا في لوحة التطبيق.',
  unknown_platform: 'منصة غير معروفة — الرابط غير صحيح.',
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
      const text = (reason && OAUTH_ERROR_AR[reason]) || 'فشل الربط — أعد المحاولة.'
      setToast({ ok: false, text: `${platformLabel(err)}: ${text}` })
    }
    router.replace(pathname, { scroll: false }) // clear params, keep scroll
  }, [ok, err, reason, router, pathname])

  return { toast, dismiss: () => setToast(null) }
}

/**
 * Result banner for a just-finished OAuth round-trip. It floats above the grid,
 * so it rides the `menu` gradient of every other floating layer; the outcome
 * reads as a small icon plus an AA-safe text tone, never a coloured fill.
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
        className="-me-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-card2 hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </motion.div>
  )
}

/** Connection state reads as a glowing dot beside quiet, AA-safe text. */
const STATE_META: Record<ConnectionState, { label: string; dot: string; text: string }> = {
  connected: { label: 'متصل', dot: 'bg-success-fill ring-2 ring-success-fill/25', text: 'text-success' },
  partial: { label: 'ناقص', dot: 'bg-warning-fill ring-2 ring-warning-fill/25', text: 'text-warning' },
  disconnected: { label: 'غير متصل', dot: 'bg-muted ring-2 ring-muted/20', text: 'text-muted' },
  error: { label: 'خطأ', dot: 'bg-danger-fill ring-2 ring-danger-fill/25', text: 'text-danger' },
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
  /**
   * Three triggers, because a 15-second poll alone made the page feel dead.
   *
   * The one that actually mattered is `focus`: connecting happens in ANOTHER tab
   * (or on the platform's own site, before the redirect lands), so the moment
   * this window comes back is the moment its answer is stale — and waiting out
   * the rest of an interval is exactly the "I have to refresh" the owner
   * reported. `visibilitychange` covers the same event for a tab switch, and the
   * interval stays as the floor for a token that expires while you sit there.
   *
   * All three call the same `/api/connections/status`, which is a vault read —
   * no realtime channel, no subscription, no cost.
   */
  useEffect(() => {
    const onWake = () => {
      if (document.visibilityState === 'visible') load()
    }
    const id = setInterval(onWake, STATUS_POLL_MS)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', onWake)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', load)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [load])
  return { statuses, refresh: load }
}

/**
 * State, as it reads on an ink ground.
 *
 * The colours are literal rather than Tailwind classes for two reasons. The
 * config REPLACES the colour scale, so `text-emerald-300` emits nothing — the
 * dead-class gate caught exactly that here. And the token palette's semantic
 * tones (`--success` #0E7C5A and friends) are tuned for AA on warm paper, which
 * makes them too dark to read on ink. These are the same hues lifted for a dark
 * ground: the ONE place in the product allowed to hold its own values, because
 * it is the one deliberately dark surface.
 */
const TILE_STATE: Record<ConnectionState, { label: string; color: string }> = {
  connected: { label: 'متصل', color: '#4fbe95' },
  partial: { label: 'ناقص', color: '#d4ad3c' },
  disconnected: { label: 'غير موصول', color: 'rgba(255,255,255,0.42)' },
  error: { label: 'خطأ', color: '#e87095' },
}

/**
 * The platform container, on ink.
 *
 * Built to the owner's reference — a dark card, a rim that breathes, a pulsing
 * status — with the WebGL shader replaced by a CSS gradient (see `.tile-ink` in
 * globals.css for why). It is the one deliberately dark surface in a light-only
 * system, because these six cards are the only place where the CONTENT is other
 * people's brands: on ink, Facebook blue and YouTube red and TikTok black sit
 * beside one another without the page taking a side.
 *
 * The connected state gets a real pulse — two stacked dots, one blurring outward
 * — because "is this live" is the single question the card is asked, and a
 * static dot answers it more quietly than it deserves.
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
  const state = TILE_STATE[status.state]
  const live = status.state === 'connected'

  return (
    <button
      type="button"
      onClick={onOpen}
      className="tile-ink group relative block w-full overflow-hidden rounded-card p-5 text-start"
    >
      <div className="flex items-start gap-4">
        {/* The mark on its own tile — the platform's colour at 12% with the glyph
            carrying it fully, which on ink reads as the brand rather than as a
            coloured chip. */}
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-in ring-1 ring-inset ring-white/10"
          style={{ backgroundColor: `${meta.brandColor}1f`, color: meta.brandColor }}
        >
          <PlatformIcon platform={id} className="h-[22px] w-[22px]" />
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-card font-semibold text-white">{meta.labelAr}</span>

          {/* The account, when the exchange recorded one — the fact that turns
              "connected" into something you can act on. */}
          <span className="mt-1 block truncate text-xs leading-relaxed text-white/45">
            {live && status.accountName ? status.accountName : meta.descriptionAr}
          </span>
        </span>

        <ArrowUpLeft className="h-4 w-4 shrink-0 text-white/25 transition-colors group-hover:text-white/70" />
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
        <span
          className="inline-flex items-center gap-2 text-xs font-medium"
          style={{ color: state.color }}
        >
          <span aria-hidden className="relative flex h-2 w-2">
            {live && (
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-70"
                style={{ backgroundColor: state.color }}
              />
            )}
            <span
              className="relative inline-flex h-2 w-2 rounded-full"
              style={{ backgroundColor: state.color }}
            />
          </span>
          {state.label}
        </span>

        <span className="inline-flex items-center gap-1.5 text-xs text-white/40">
          {meta.hasInsights ? (
            <>
              <ChartNoAxesCombined className="h-3.5 w-3.5 shrink-0" />
              تحليلات
            </>
          ) : (
            'ربط بالمفاتيح'
          )}
        </span>
      </div>
    </button>
  )
}

/**
 * The status of a platform the vault said nothing about.
 *
 * One helper rather than two identical literals: `PlatformStatus` gained four
 * fields when the overview stopped reading the (never-written) `platform_accounts`
 * table, and two hand-written fallbacks are two places to forget.
 */
function unknownStatus(id: PlatformId): PlatformStatus {
  return {
    id,
    state: 'disconnected',
    setKeys: [],
    missingKeys: [],
    noteAr: null,
    reason: 'no-token',
    connectedAt: null,
    expiresAt: null,
    accountName: null,
  }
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

  const activeStatus: PlatformStatus | null = active ? byId.get(active) ?? unknownStatus(active) : null

  return (
    <>
      <AnimatePresence>
        {toast && <OAuthToast toast={toast} onDismiss={dismiss} />}
      </AnimatePresence>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {PLATFORM_ORDER.map((id) => {
          const status: PlatformStatus = byId.get(id) ?? unknownStatus(id)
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

      <PlatformDrawer
        platformId={active}
        status={activeStatus}
        onClose={() => setActive(null)}
        onChanged={refresh}
      />
    </>
  )
}
