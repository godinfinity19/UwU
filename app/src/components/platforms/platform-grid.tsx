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
 * The luminance below which a brand colour stops being a colour on ink.
 *
 * Real brand hues cluster around 0.19–0.21 relative luminance (YouTube red
 * 0.213, Instagram 0.209, Facebook blue 0.198) while the black-branded ones sit
 * at 0.000. Nothing lives in between, so the floor can be low enough that no
 * genuine colour is ever overridden.
 */
const INK_LUMA_FLOOR = 0.08

/** One sRGB channel, linearised (WCAG relative-luminance definition). */
function linearize(channel: number): number {
  const s = channel / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/**
 * A brand colour, made legible on ink.
 *
 * Threads ships `#000000` and TikTok `#010101`, so painting a mark in its own
 * brand colour on a dark card produced an empty square — which is exactly what
 * shipped, twice over. The alternative was a hand-written second colour per
 * platform in the registry, a list that goes stale the moment a platform is
 * added and nobody remembers the rule. So the tile MEASURES instead: anything
 * that cannot carry itself against this ground is drawn in white.
 */
function onInk(hex: string): string {
  const body = hex.replace('#', '')
  if (body.length !== 6) return '#ffffff'
  const value = Number.parseInt(body, 16)
  if (Number.isNaN(value)) return '#ffffff'
  const luma =
    0.2126 * linearize((value >> 16) & 0xff) +
    0.7152 * linearize((value >> 8) & 0xff) +
    0.0722 * linearize(value & 0xff)
  return luma < INK_LUMA_FLOOR ? '#ffffff' : hex
}

/**
 * The platform container, on ink.
 *
 * Built to the owner's reference — a dark card, a liquid gradient moving under
 * the surface, a rim that breathes, a pulsing status. The WebGL shader is a pair
 * of CSS pseudo-elements instead (see `.tile-ink` in globals.css for why); what
 * the shader was for — colour that drifts rather than sits — is kept.
 *
 * It is the one deliberately dark surface in a light-only system, because these
 * six cards are the only place where the CONTENT is other people's brands: on
 * ink, Facebook blue and YouTube red and Threads black sit beside one another
 * without the page taking a side.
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
  const mark = onInk(meta.brandColor)

  return (
    <button
      type="button"
      onClick={onOpen}
      className="tile-ink group relative block w-full overflow-hidden rounded-card p-5 text-start"
    >
      {/* Above the liquid and the veil, both of which paint at z-index 0. */}
      <span className="relative z-10 block">
        <span className="flex items-start gap-4">
          {/* The mark on its own tile — the platform's colour at 12% with the
              glyph carrying it fully, which on ink reads as the brand rather
              than as a coloured chip. */}
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-in ring-1 ring-inset ring-white/10"
            style={{ backgroundColor: `${mark}1f`, color: mark }}
          >
            <PlatformIcon platform={id} className="h-[22px] w-[22px]" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="block truncate text-card font-semibold text-white">{meta.labelAr}</span>

            {/* The account, when the exchange recorded a NAME for it — the fact
                that turns "connected" into something you can act on. Opaque
                handles deliberately do not reach here (see status.ts). */}
            <span className="mt-1 block truncate text-xs leading-relaxed text-white/65">
              {live && status.accountName ? status.accountName : meta.descriptionAr}
            </span>
          </span>

          <ArrowUpLeft className="h-4 w-4 shrink-0 text-white/35 transition-colors group-hover:text-white/80" />
        </span>

        <span className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.1] pt-4">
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

          <span className="inline-flex items-center gap-1.5 text-xs text-white/55">
            {meta.hasInsights ? (
              <>
                <ChartNoAxesCombined className="h-3.5 w-3.5 shrink-0" />
                تحليلات
              </>
            ) : (
              'ربط بالمفاتيح'
            )}
          </span>
        </span>
      </span>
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
