'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowUpLeft, ChartNoAxesCombined, CheckCircle2, KeyRound, RotateCw, X, XCircle } from 'lucide-react'
import { oauthReturnPath } from '@/lib/oauth/return-path'
import { cn } from '@/lib/utils'
import { PLATFORM_ORDER, PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { ConnectionState, PlatformId, PlatformStatus } from '@/lib/platforms/types'
import { PlatformIcon } from './platform-icons'
import { PlatformDrawer } from './platform-drawer'
import { isOAuthPlatform } from './oauth-connect'
import { openOAuthPopup, useOAuthMessage, type OAuthResult } from './oauth-popup'

const STATUS_POLL_MS = 15000

/** Friendly message per OAuth-callback failure reason. */
const OAUTH_ERROR_AR: Record<string, string> = {
  app_credentials_missing:
    'Sign-in could not start — enter both the Client ID and Secret in “Developer settings”; one alone is not enough.',
  denied: 'Permission was cancelled on the platform screen. Nothing changed.',
  state_mismatch: 'Verification timed out (10 minutes) or completed in another window. Start again from the same tab.',
  pkce_missing: 'Verification key was lost during redirect. Please start again.',
  /* The single most useful sentence on this page: this failure is almost always
     a redirect URI that is not registered character-for-character. */
  exchange_failed: 'The platform rejected the token exchange — the redirect URI is likely not registered character-for-character in the app console.',
  unknown_platform: 'Unknown platform — invalid link.',
  origin_mismatch:
    'Connections must start from the dashboard address itself (where the callback is registered). Open the dashboard at its own address and try again.',
  session_expired: 'Your session expired while connecting. Sign in to the dashboard and try again.',
}

function platformLabel(platform: string): string {
  return (PLATFORM_REGISTRY as Record<string, { labelAr: string }>)[platform]?.labelAr ?? platform
}

type Toast = { ok: boolean; text: string }

function toastFor(result: OAuthResult): Toast | null {
  if (result.ok) return { ok: true, text: `Connected ${platformLabel(result.ok)} ✅` }
  if (result.error) {
    const text = (result.reason && OAUTH_ERROR_AR[result.reason]) || 'Connection failed — please try again.'
    return { ok: false, text: `${platformLabel(result.error)}: ${text}` }
  }
  return null
}

/**
 * The outcome of an OAuth round-trip, from either of the two ways it can arrive.
 *
 * The query string is the full-page path: the callback redirected this window,
 * so the params are read once and then stripped so a refresh cannot re-show a
 * stale banner. The popup path never touches the URL — `/auth/done` posts the
 * same shape straight into this window and closes — and that is what removed
 * the refresh. Both feed one handler, so one place decides what a result means.
 */
function useOAuthOutcome(onConnected: () => void): { toast: Toast | null; dismiss: () => void } {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const [toast, setToast] = useState<Toast | null>(null)

  const ok = searchParams.get('oauth_ok')
  const err = searchParams.get('oauth_error')
  const reason = searchParams.get('reason')

  useEffect(() => {
    if (!ok && !err) return
    setToast(toastFor({ ok, error: err, reason, redirect: null }))
    if (ok) onConnected()
    router.replace(pathname, { scroll: false }) // clear params, keep scroll
  }, [ok, err, reason, router, pathname, onConnected])

  useOAuthMessage(
    useCallback(
      (result: OAuthResult) => {
        /* Meta handed back more than one Page: the choice needs a full window,
           so the popup told us where to go rather than rendering it itself. */
        /* Re-checked on arrival: the message passed an origin check, but any
           script on this origin can post one, so the path is held to the same
           allow-list `/auth/done` applies (SEC-30). */
        const next = oauthReturnPath(result.redirect)
        if (next) {
          router.push(next)
          return
        }
        setToast(toastFor(result))
        if (result.ok) onConnected()
      },
      [router, onConnected],
    ),
  )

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
        aria-label="Close"
        className="-me-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-card2 hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </motion.div>
  )
}

/* `STATE_META` lived here — the paper-palette version of the status row, left
   behind when the tiles went to ink and `TILE_STATE` replaced it. Deleted rather
   than kept: two tables describing the same four states is how one of them
   quietly becomes wrong. */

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
   * The floor, not the mechanism.
   *
   * A connection made in THIS window now reports itself the instant it lands
   * (see `oauth-popup.ts`), so none of these three triggers is what makes the
   * page feel live any more. They cover what a message cannot: a token that
   * expires while you sit here, and a connection made in another tab or by a
   * colleague. `focus`/`visibilitychange` catch the second cheaply — the moment
   * this window comes back is the moment its answer is stale — and the interval
   * catches the first.
   *
   * All of them call the same `/api/connections/status`, which is a vault read.
   * No realtime channel, no subscription, no cost.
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

/* ── the three faces ──────────────────────────────────────────────────────────
   A container that looks the same whether or not it is connected is a container
   you have to READ to find out. These are three different objects: an
   invitation, a live account, and a repair. Each is laid out around the single
   thing it is for, so the state is legible from across the room and the one
   action that matters is the only button on it. */

type TileFace = 'invite' | 'live' | 'renew'

/**
 * Which face a status wears.
 *
 * The distinction that earns its keep is `invite` vs `renew`: "you have never
 * linked this" and "your link stopped working" are different problems, produce
 * different feelings, and deserve different sentences. Everything else that is
 * not connected is an invitation — including a half-entered set of manual keys,
 * because nothing was ever working to lose.
 */
function faceOf(status: PlatformStatus): TileFace {
  if (status.state === 'connected') return 'live'
  if (status.state === 'error' || status.reason === 'expired') return 'renew'
  return 'invite'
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
 * Glyph size per face — the mark grows as the state improves.
 *
 * There is no "well" any more. The mark used to sit on a rounded square of its
 * own brand colour at 12%, which put a coloured box around six logos that are
 * already shapes — Facebook's mark IS a circle, YouTube's IS a rounded
 * rectangle — so the box was a second container drawn around a container. The
 * glyph stands on the card now, at the size the face calls for.
 */
const MARK_SIZE: Record<TileFace, string> = {
  invite: 'h-[30px] w-[30px]',
  live: 'h-[46px] w-[46px]',
  renew: 'h-[38px] w-[38px]',
}

/**
 * The platform's mark, arriving.
 *
 * It springs in from nothing on every face change, and that is not decoration:
 * the face IS the state, so a state change should be something caught out of
 * the corner of the eye rather than noticed on the next visit. The entrance is
 * `scale` + `opacity` only — both composited, both free — and a reduced-motion
 * reader gets the mark already in place.
 *
 * On the `renew` face the glyph goes grey and one arc of its own brand colour
 * travels the rim (`.mark-orbit`), because a mark that has lost its colour has
 * also lost the only thing that said which platform it was.
 */
function MarkWell({ id, face, color }: { id: PlatformId; face: TileFace; color: string }) {
  const reduce = useReducedMotion()
  const ailing = face === 'renew'

  return (
    <motion.span
      /* `.mark-pulse` glows via `drop-shadow`, which follows the glyph's own
         alpha — so an ailing YouTube throbs red along the shape of the logo
         rather than inside a box drawn around it. */
      className={cn('relative flex shrink-0 items-center justify-center', ailing && 'mark-pulse')}
      style={{
        color: ailing ? 'rgb(255 255 255 / 0.55)' : color,
        ...({ '--mark': color } as React.CSSProperties),
      }}
      initial={reduce ? false : { scale: 0.2, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 280, damping: 18, mass: 0.7 }}
    >
      <PlatformIcon platform={id} className={cn('relative', MARK_SIZE[face])} />
    </motion.span>
  )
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
  connected: { label: 'Connected', color: '#4fbe95' },
  partial: { label: 'Incomplete', color: '#d4ad3c' },
  disconnected: { label: 'Disconnected', color: 'rgba(255,255,255,0.42)' },
  error: { label: 'Error', color: '#e87095' },
}

/** What the one button on a tile does, and what it says. */
type TileAction = { kind: 'oauth' | 'drawer'; label: string } | { kind: 'none' }

function actionFor(id: PlatformId, face: TileFace, status: PlatformStatus): TileAction {
  if (face === 'live') return { kind: 'none' }
  // Instagram is not a thing you connect — it arrives with Facebook (ADR-030).
  if (id === 'instagram') return { kind: 'none' }

  if (isOAuthPlatform(id)) {
    /* A button whose prerequisites are missing is not a button — it is a control
       that looks live and bounces (ADR-043). Send them to where the App
       credentials are entered instead, and say that is what it does. */
    /* `status.appReady` is the server's answer (deployment env OR an org's own
       app registration). The client used to ask whether the CUSTOMER had saved a
       Client Secret, which turned a sign-in button into "complete app details"
       for people who were never supposed to have one. */
    if (!status.appReady) return { kind: 'drawer', label: 'Connection not configured — view details' }
    const label = PLATFORM_REGISTRY[id].labelAr
    return { kind: 'oauth', label: face === 'renew' ? `Reconnect ${label}` : `Sign in with ${label}` }
  }
  return { kind: 'drawer', label: 'Connect with API keys' }
}

/**
 * The tile's action: glass, and nothing drawn around it.
 *
 * It carries the platform's own mark at the leading edge, so the button says
 * which door it opens without the label being read — which matters most on the
 * `renew` face, where the big mark above it has deliberately gone grey.
 */
function GlassAction({
  id,
  label,
  color,
  busy,
  onClick,
}: {
  id: PlatformId
  label: string
  color: string
  busy: boolean
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="btn-glass flex min-h-11 w-full items-center justify-center gap-2.5 rounded-in px-4 py-2.5 text-sm font-semibold disabled:opacity-70"
    >
      <span
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.14]"
        style={{ color }}
      >
        {busy ? (
          <RotateCw className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <PlatformIcon platform={id} className="h-3.5 w-3.5" />
        )}
      </span>
      <span className="truncate">{busy ? 'Opening sign-in window…' : label}</span>
    </button>
  )
}

/** The status line a face shows when it has no button to show instead. */
function FootRow({
  face,
  state,
  live,
  hasInsights,
  note,
}: {
  face: TileFace
  state: { label: string; color: string }
  live: boolean
  hasInsights: boolean
  note: string | null
}) {
  /* A platform with no button and no connection has one thing worth saying, and
     it is not "Disconnected" — it is WHY. Instagram's note is the whole point of
     its card. */
  if (!live && note) {
    return <p className="line-clamp-3 text-xs leading-relaxed text-white/60">{note}</p>
  }

  return (
    <div
      className={cn(
        'flex w-full items-center gap-3 border-t border-white/[0.1] pt-4',
        face === 'invite' ? 'justify-between' : 'justify-center',
      )}
    >
      <span className="inline-flex items-center gap-2 text-xs font-medium" style={{ color: state.color }}>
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

      {/* The chip says what this card can actually DO, not what an adapter
          exists for. An "Analytics" badge on a platform whose insight keys are
          missing is the same lie the drawer used to tell one layer down. */}
      {hasInsights ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-white/55">
          <ChartNoAxesCombined className="h-3.5 w-3.5 shrink-0" />
          Analytics
        </span>
      ) : (
        face === 'invite' && (
          <span className="inline-flex items-center gap-1.5 text-xs text-white/55">
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            API keys
          </span>
        )
      )}
    </div>
  )
}

/**
 * The platform container, on ink — one card, three faces.
 *
 * Built to the owner's reference: a dark card with a tide of orange moving under
 * grain, a rim that breathes, and a mark that springs in. The WebGL shader is
 * CSS instead (see `.tile-ink` in globals.css for why); what the shader was FOR
 * — colour that drifts rather than sits — is kept.
 *
 * It is the one deliberately dark surface in a light-only system, because these
 * six cards are the only place where the CONTENT is other people's brands: on
 * ink, Facebook blue and YouTube red and Threads black sit beside one another
 * without the page taking a side.
 *
 * The card is a <div> with a full-bleed button BEHIND its content rather than a
 * <button> wrapping everything, because a face carries its own action and a
 * button inside a button is not a thing the DOM allows.
 */
function PlatformTile({
  id,
  status,
  onOpen,
  onConnect,
  busy,
}: {
  id: PlatformId
  status: PlatformStatus
  /** Carries the card's own rect, so the dialog can grow out of THIS card. */
  onOpen: (origin: DOMRect) => void
  onConnect: () => void
  busy: boolean
}) {
  const meta = PLATFORM_REGISTRY[id]
  const state = TILE_STATE[status.state]
  const face = faceOf(status)
  const mark = onInk(meta.brandColor)
  const action = actionFor(id, face, status)

  return (
    <div className="tile-ink group relative overflow-hidden rounded-card">
      {/* Three explicit layers: two tides (z-0), the veil over them (z-1), the
          card's target (z-10) and its face (z-20). They were pseudo-elements,
          which paint around real children rather than among them — so the veil
          landed between the two tides and only dimmed one of them. */}
      <span aria-hidden className="tide tide-a" />
      <span aria-hidden className="tide tide-b" />
      <span aria-hidden className="tile-veil" />

      {/* The card's own target. BEHIND the content so the face's own button
          wins, and labelled because it holds no text of its own. */}
      {/* `outline-offset` is POSITIVE now. A negative offset draws the focus
          ring inside the card's own radius, where a rounded rectangle shows it
          hardest at the four corners — which read as a hairline flickering in
          the corners rather than as a focus ring. */}
      <button
        type="button"
        onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())}
        aria-label={`Open ${meta.labelAr}`}
        className="absolute inset-0 z-10 rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      />

      <ArrowUpLeft
        aria-hidden
        className="absolute end-4 top-4 z-20 h-4 w-4 text-white/25 transition-colors group-hover:text-white/70"
      />

      {/* pointer-events-none keeps the whole card clickable; the action opts
          back in for itself. */}
      <div className="pointer-events-none relative z-20 flex min-h-[244px] flex-col p-5">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={face}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={cn('flex flex-1 flex-col', face !== 'invite' && 'items-center text-center')}
          >
            <MarkWell id={id} face={face} color={mark} />

            <h3
              className={cn(
                'max-w-full truncate font-semibold text-white',
                face === 'live' ? 'mt-3.5 text-lead' : 'mt-4 text-card',
              )}
            >
              {meta.labelAr}
            </h3>

            <p
              className={cn(
                'mt-1.5 max-w-full text-xs leading-relaxed text-white/65',
                face === 'invite' ? 'line-clamp-2' : 'line-clamp-1',
              )}
            >
              {face === 'live'
                ? (status.accountName ?? 'Account connected and ready to publish')
                : face === 'renew'
                  ? 'Connection lost — sign in again to restore it'
                  : meta.descriptionAr}
            </p>

            <div className="mt-auto w-full pt-4">
              {action.kind === 'none' ? (
                <FootRow
                  face={face}
                  state={state}
                  live={face === 'live'}
                  hasInsights={status.canReadInsights}
                  note={status.noteAr}
                />
              ) : (
                <div className="pointer-events-auto">
                  <GlassAction
                    id={id}
                    label={action.label}
                    color={mark}
                    busy={busy && action.kind === 'oauth'}
                    onClick={
                      action.kind === 'oauth'
                        ? onConnect
                        : (event: React.MouseEvent<HTMLButtonElement>) =>
                            onOpen(
                              (event.currentTarget.closest('.tile-ink') as HTMLElement)
                                .getBoundingClientRect(),
                            )
                    }
                  />
                </div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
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
    canPublish: false,
    canReadInsights: false,
    missingForInsights: [],
    appReady: false,
  }
}

/** The platform containers grid + a detail slide-over (one open at a time). */
export function PlatformGrid({ initialStatuses }: { initialStatuses: PlatformStatus[] }) {
  const { statuses, refresh } = useLiveStatuses(initialStatuses)
  const { toast, dismiss } = useOAuthOutcome(refresh)
  const [active, setActive] = useState<PlatformId | null>(null)
  /* Where the dialog should come FROM. Captured at the click, because by the
     time it animates the card may be under a scrim and re-measuring would give
     the wrong answer. */
  const [origin, setOrigin] = useState<DOMRect | null>(null)
  const [connecting, setConnecting] = useState<PlatformId | null>(null)
  const byId = new Map(statuses.map((s) => [s.id, s]))

  const open = useCallback((id: PlatformId, rect: DOMRect) => {
    setOrigin(rect)
    setActive(id)
  }, [])

  // The popup answered — either way it is no longer in flight, so the button
  // stops saying it is opening one.
  useEffect(() => {
    if (toast) setConnecting(null)
  }, [toast])

  /**
   * Start a connection in a child window.
   *
   * Called straight out of a click, because a popup opened outside a user
   * gesture is blocked. If the browser blocks it anyway, fall through to the
   * full-page navigation that shipped before this file — the callback lands on
   * /connections exactly as it always did, and nothing is lost but the instant.
   */
  const connect = useCallback((id: PlatformId) => {
    setConnecting(id)
    /* The second argument is the fix for a button that could get stuck forever:
       close the platform's window without finishing and nothing is ever posted
       back, so "opening the sign-in window…" was permanent until a reload. Now
       the window closing — for ANY reason — ends the pending state, and the
       card is immediately ready for another attempt. */
    if (!openOAuthPopup(id, () => setConnecting(null))) {
      window.location.href = `/api/connections/${id}/oauth/start`
    }
  }, [])

  const activeStatus: PlatformStatus | null = active ? byId.get(active) ?? unknownStatus(active) : null

  return (
    <>
      <AnimatePresence>{toast && <OAuthToast toast={toast} onDismiss={dismiss} />}</AnimatePresence>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {PLATFORM_ORDER.map((id) => {
          const status: PlatformStatus = byId.get(id) ?? unknownStatus(id)
          return (
            <PlatformTile
              key={id}
              id={id}
              status={status}
              busy={connecting === id}
              onOpen={(rect) => open(id, rect)}
              onConnect={() => connect(id)}
            />
          )
        })}
      </div>

      <PlatformDrawer
        platformId={active}
        status={activeStatus}
        origin={origin}
        onClose={() => setActive(null)}
        onChanged={refresh}
      />
    </>
  )
}
