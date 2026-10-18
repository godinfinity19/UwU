'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Settings2, Unplug, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import { PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { PlatformId, PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { PlatformIcon } from './platform-icons'
import { ConnectFlow } from './connect-flow'
import { InsightsPanel } from './insights-panel'
import { ManualConnectForm } from './manual-connect-form'
import { DisconnectForm } from './oauth-connect'

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * One platform, in one dialog, in ONE of two states.
 *
 * ## What this replaces, and why the old shape was the bug
 *
 * It had TABS: "Analytics" and a second one whose label changed with the state —
 * "Sign in" when nothing was connected. A tab that says "sign in" is
 * indistinguishable from a button that signs you in, so the owner pressed it,
 * the tab merely switched, and the product read as broken. He reported it three
 * times. It was never the button; it was a tab wearing a button's words.
 *
 * There are no tabs now. A platform is either connected or it is not, and each
 * state gets the whole surface:
 *
 *   NOT CONNECTED → one sentence saying what linking does, one button, and the
 *                   developer credentials folded away underneath.
 *   CONNECTED     → the account it is connected AS, its numbers, and a single
 *                   gear holding the one destructive action.
 *
 * The second thing that was wrong was the surface itself: the panel used
 * `.overlay-glass`, which is the 40%-ink SCRIM that belongs *behind* a dialog —
 * so card-coloured text was being rendered on a dark ground. It is `.sheet` now,
 * a white card that floats.
 */
const DIALOG_MAX_W = 720
const DIALOG_MAX_H = 820

/**
 * The dialog's opening move: it grows OUT of the card that was pressed.
 *
 * A modal that fades in at the centre of the screen has no relationship to the
 * thing you clicked — you press a card on the right and a panel appears in the
 * middle, and the eye has to find it again. Measuring the card and starting the
 * dialog there turns two objects into one: the card expands, and closing runs it
 * backwards so it lands back where it belongs. This is the macOS window-open
 * gesture and the reason it works is continuity, not decoration.
 *
 * `rotateX` is small on purpose. Enough that the panel reads as swinging toward
 * you off a surface rather than merely scaling; more than about 10° and the type
 * visibly skews during the first frames.
 */
function originTransform(origin: DOMRect | null | undefined) {
  if (typeof window === 'undefined' || !origin) {
    return { opacity: 0, scaleX: 0.965, scaleY: 0.965, y: 16, x: 0, rotateX: 6 }
  }
  const width = Math.min(window.innerWidth * 0.94, DIALOG_MAX_W)
  const height = Math.min(window.innerHeight * 0.88, DIALOG_MAX_H)
  return {
    opacity: 0,
    /* Distance from the viewport centre — where the dialog ends up — to the
       centre of the card that was pressed. */
    x: origin.left + origin.width / 2 - window.innerWidth / 2,
    y: origin.top + origin.height / 2 - window.innerHeight / 2,
    /* TWO scales, matched to the card's actual proportions. One uniform scale
       started the panel at the wrong shape and the first frames read as a
       cross-fade; scaling each axis to the card means frame zero IS the card. */
    scaleX: origin.width / width,
    scaleY: origin.height / height,
    rotateX: 10,
  }
}

/**
 * The genie: squash on the way out, stretch on the way in.
 *
 * A straight interpolation from the card's rect to the dialog's is a resize, and
 * a resize is the one thing this gesture must not look like. What makes the
 * macOS effect read as a physical object is that the shape LEADS the position —
 * it stretches along the axis it is travelling before it arrives, then settles.
 * So the middle keyframe deliberately overshoots on one axis and undershoots on
 * the other, and the spring resolves the last few percent.
 *
 * `times` is explicit because the default even spacing puts the stretch at the
 * halfway point, where it reads as a wobble. It belongs early — a third of the
 * way in, while there is still distance left to cover.
 */
function genieIn(from: ReturnType<typeof originTransform>) {
  return {
    opacity: [0, 1, 1],
    x: [from.x, from.x * 0.22, 0],
    y: [from.y, from.y * 0.22, 0],
    scaleX: [from.scaleX, from.scaleX + (1 - from.scaleX) * 0.82, 1],
    scaleY: [from.scaleY, from.scaleY + (1 - from.scaleY) * 0.62, 1],
    rotateX: [from.rotateX ?? 10, 3, 0],
  }
}

export function PlatformDrawer({
  platformId,
  status,
  origin,
  onClose,
  onChanged,
}: {
  platformId: PlatformId | null
  status: PlatformStatus | null
  /** The rect of the card that opened this, so it can grow out of it. */
  origin?: DOMRect | null
  onClose: () => void
  /** Something was connected or disconnected — re-read the vault, don't wait. */
  onChanged?: () => void
}) {
  const open = platformId != null
  const meta = platformId ? PLATFORM_REGISTRY[platformId] : null
  const connected = status?.state === 'connected'

  /**
   * Did the connection become true WHILE this dialog was open?
   *
   * The distinction matters: opening an already-connected platform should show
   * its numbers, not congratulate you on something you did last week. Only the
   * transition earns the banner, and it retires itself — the header's live dot
   * carries the state from then on.
   */
  /* ⚠️ `null` means "no baseline yet", and that distinction is the whole fix.
     Seeding the ref with `connected` looks equivalent and is not: the dialog is
     always mounted, so `connected` is FALSE whenever it is shut. Opening an
     already-connected platform therefore read as false→true and fired the
     "connected successfully!" banner every single time — over a platform linked
     last week, and (in the same frame) above the panel explaining that its
     insights keys are missing. The first pass after opening only records where
     things stood; only a change AFTER that is an event. */
  const wasConnected = useRef<boolean | null>(null)
  const [celebrate, setCelebrate] = useState(false)

  useEffect(() => {
    if (!open) {
      wasConnected.current = null
      setCelebrate(false)
      return
    }
    if (wasConnected.current === null) {
      wasConnected.current = connected // baseline for this visit, not an event
      return
    }
    const justConnected = connected && !wasConnected.current
    wasConnected.current = connected
    if (!justConnected) return
    setCelebrate(true)
    const timer = setTimeout(() => setCelebrate(false), 2600)
    return () => clearTimeout(timer)
  }, [open, connected])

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
        /* `perspective` lives on the ANCESTOR, never on the animated element —
           a 3D transform reads as depth only when the vanishing point belongs
           to the scene rather than to the object moving in it. */
        <div className="fixed inset-0 z-50" style={{ perspective: 1600 }}>
          {/* `.scrim-dialog`, not `.overlay-glass`. The "orange glow around the
              dialog" the owner kept seeing was this layer being too thin: at 40%
              ink over a 3px blur, six dark cards with a moving colour tide bleed
              straight through and pool around the white sheet. No shadow was
              ever involved — the scrim simply has to cover. */}
          <motion.div
            className="scrim-dialog absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={meta.labelAr}
            /* `.glass-panel`, not `.sheet`. A solid white card floating over a
               darkened page is a poster; the frosted pane takes the blurred
               page with it, which is the material this product's dialogs are
               made of. `.sheet` stays what it is for menus, where a popover
               that lets the page through is just harder to read. */
            className="glass-panel absolute inset-0 m-auto flex max-h-[min(88vh,820px)] w-[min(94vw,720px)] flex-col overflow-hidden rounded-card"
            style={{ transformOrigin: 'center center' }}
            initial={originTransform(origin)}
            animate={genieIn(originTransform(origin))}
            /* Closing runs the same shape backwards, so the panel folds into the
               card it came out of rather than fading where it stands. */
            exit={originTransform(origin)}
            transition={{
              duration: 0.5,
              ease: [0.16, 1, 0.3, 1],
              times: [0, 0.34, 1],
              /* Opacity is pulled out and made much faster, or the panel spends
                 the whole stretch half-transparent and the gesture reads as a
                 fade with a wobble in it. */
              opacity: { duration: 0.16, ease: EASE, times: [0, 0.5, 1] },
            }}
          >
            <Header
              platformId={platformId}
              labelAr={meta.labelAr}
              brandColor={meta.brandColor}
              accountName={status.accountName}
              connected={connected}
              onClose={onClose}
              onChanged={onChanged}
            />

            <FadingScroll>
              {/* The two states never coexist, and the swap is a real transition
                  rather than a re-render — the numbers arriving is the moment the
                  connection becomes true, and it should look like it. */}
              <AnimatePresence mode="wait" initial={false}>
                {connected ? (
                  <motion.div
                    key="connected"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.32, ease: EASE }}
                  >
                    {/* The moment the connection becomes true, said once and
                        then retired. A permanent green banner over a working
                        connection is noise; the header's live dot carries the
                        state from here on. */}
                    <AnimatePresence>
                      {celebrate && (
                        <motion.div
                          key="just-connected"
                          initial={{ opacity: 0, y: -8, height: 0 }}
                          animate={{ opacity: 1, y: 0, height: 'auto' }}
                          exit={{ opacity: 0, y: -8, height: 0 }}
                          transition={{ duration: 0.34, ease: EASE }}
                          className="overflow-hidden"
                        >
                          <p className="mb-5 flex items-center gap-2.5 rounded-card border border-success-line bg-success-wash px-4 py-3 text-sm font-medium text-success-ink">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            Connected successfully — fetching metrics now…
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* ⚠️ `canReadInsights`, NOT `hasInsights`.
                        `hasInsights` says an adapter EXISTS for this platform;
                        it says nothing about whether the credentials that
                        adapter needs are in the vault. YouTube ships an adapter
                        and needs a Data API key + channel id that a sign-in
                        never provides — so mounting the panel on `hasInsights`
                        alone rendered a red "Connect YouTube first" underneath a
                        green "Connected successfully" about the same platform, in the
                        same frame. Both were true. Only one question was being
                        asked. */}
                    {status.canReadInsights ? (
                      <motion.div
                        initial={celebrate ? { opacity: 0, y: 14 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.42, ease: EASE, delay: celebrate ? 0.18 : 0 }}
                      >
                        <InsightsPanel platform={platformId} />
                      </motion.div>
                    ) : (
                      <PublishOnly meta={meta} status={status} onChanged={onChanged} />
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="disconnected"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.28, ease: EASE }}
                  >
                    {/* The "sign in from the dashboard to complete connection" strip is
                        gone. It sat above a screen whose entire subject is how
                        to sign in, restating the one thing already obvious from
                        everything under it — and it wore a warning tone for a
                        state that is not a warning: a platform you have not
                        linked yet is the normal starting point, not a problem.
                        `noteAr` still exists and is still used where it carries
                        something the flow cannot say (Instagram's derivation,
                        an expired token). */}
                    <ConnectFlow meta={meta} status={status} onChanged={onChanged} />
                  </motion.div>
                )}
              </AnimatePresence>
            </FadingScroll>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

/**
 * Connected for publishing, not for measuring — said plainly, once.
 *
 * This is the state that used to render an insights panel and let it fail. Two
 * different shapes, because they are two different facts:
 *
 *   · an adapter EXISTS and its keys are missing → name the keys, and open the
 *     door that takes them. This is actionable, so it gets a form.
 *   · no adapter exists at all → the platform is fully connected and there is
 *     simply nothing to read. Nothing is missing; nothing is broken. Saying
 *     "add your keys" here would be inventing a task.
 */
function PublishOnly({
  meta,
  status,
  onChanged,
}: {
  meta: PlatformMeta
  status: PlatformStatus
  onChanged?: () => void
}) {
  const fixable = status.missingForInsights.length > 0
  const fields = meta.fields.filter((f) => status.missingForInsights.includes(f.vaultKey))

  if (!fixable) {
    return (
      <div className="glass-tile px-6 py-12 text-center">
        <p className="text-card font-semibold text-ink-900">{meta.labelAr} is connected and ready to publish</p>
        <p className="mx-auto mt-2 max-w-[46ch] text-sm leading-relaxed text-ink-600">
          This platform does not return analytics to the dashboard yet — no metrics adapter is built for it, and nothing is missing on your end.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="glass-tile flex items-start gap-3 px-4 py-3.5">
        <span
          aria-hidden
          className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-success-fill ring-2 ring-success-fill/25"
        />
        <p className="text-sm leading-relaxed text-ink-700">
          <span className="font-semibold text-ink-900">Publishing works.</span> Analytics are what is missing —{' '}
          {meta.labelAr} grants publishing via sign-in and analytics via a manually entered API key, by platform design.
        </p>
      </div>

      <div>
        <h3 className="text-lead font-semibold text-fg">Enable analytics</h3>
        <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
          Save these values and metrics will appear here right away. They do not affect publishing at all.
        </p>
      </div>

      <ManualConnectForm
        meta={meta}
        status={status}
        onlyKeys={status.missingForInsights}
        onSaved={onChanged}
      />

      {fields.length > 0 && (
        <p className="text-xs leading-relaxed text-ink-500">
          The fields above are what is missing:{' '}
          <span className="font-medium text-ink-700">{fields.map((f) => f.labelAr).join(' · ')}</span>
        </p>
      )}
    </div>
  )
}

/**
 * The mark, the name, the account — and, only when connected, one gear.
 *
 * The icon well was `bg-gradient-info`, a blue→cyan gradient left over from a
 * retired design language, which rendered as an orange-ish tile under the new
 * tokens and fought every platform's own colour. It is the platform's brand hue
 * at 10%, with the glyph itself carrying the full colour — so Facebook reads
 * blue, TikTok reads black, YouTube reads red, without any of them shouting.
 */
function Header({
  platformId,
  labelAr,
  brandColor,
  accountName,
  connected,
  onClose,
  onChanged,
}: {
  platformId: PlatformId
  labelAr: string
  brandColor: string
  accountName: string | null
  connected: boolean
  onClose: () => void
  onChanged?: () => void
}) {
  const [menu, setMenu] = useState(false)

  return (
    <div className="flex items-center gap-4 border-b border-white/50 px-6 py-5">
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-card"
        style={{ backgroundColor: `${brandColor}1a`, color: brandColor }}
      >
        <PlatformIcon platform={platformId} className="h-6 w-6" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-card font-semibold text-fg">{labelAr}</p>

        {/* WHICH account — the fact a green tick cannot carry. It animates in
            because it arrives after the connection, not with the header. */}
        <AnimatePresence mode="wait" initial={false}>
          {connected ? (
            <motion.span
              key={accountName ?? 'connected'}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: EASE }}
              className="mt-1 flex min-w-0 items-center gap-2 text-xs text-success"
            >
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-success-fill ring-2 ring-success-fill/25"
              />
              <span className="truncate">{accountName ? accountName : 'Connected'}</span>
            </motion.span>
          ) : (
            <motion.span
              key="off"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: EASE }}
              className="mt-1 flex items-center gap-2 text-xs text-muted"
            >
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-ink-300" />
              Disconnected
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* The one destructive action lives behind a gear, not beside the numbers.
          A "disconnect" button sitting next to a working connection is an
          invitation to end it by accident. */}
      {connected && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenu((v) => !v)}
            aria-label="Connection settings"
            aria-expanded={menu}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-ink-50 hover:text-fg"
          >
            <Settings2 className="h-[18px] w-[18px]" />
          </button>

          <AnimatePresence>
            {menu && (
              <>
                <button
                  type="button"
                  aria-hidden
                  tabIndex={-1}
                  onClick={() => setMenu(false)}
                  className="fixed inset-0 cursor-default"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: -6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: -4 }}
                  transition={{ duration: 0.16, ease: EASE }}
                  /* `w-56` emits nothing — the spacing scale is replaced and 56
                     is not a step in it. An arbitrary value always compiles. */
                  className="sheet absolute end-0 top-full z-10 mt-2 w-[224px] rounded-card p-1.5"
                >
                  <DisconnectForm
                    platformId={platformId}
                    onDone={() => {
                      setMenu(false)
                      onChanged?.()
                      onClose()
                    }}
                  >
                    <span className="flex min-h-11 w-full items-center gap-2.5 rounded-in px-3 text-sm font-medium text-danger transition-colors hover:bg-danger-fill/10">
                      <Unplug className="h-4 w-4 shrink-0" />
                      Disconnect
                    </span>
                  </DisconnectForm>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      )}

      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-ink-50 hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

/**
 * A scroll area with no scrollbar and a fade that says how much is left.
 *
 * The bar itself is OS chrome cutting a line through a composed surface. The
 * gradient carries the same information — "there is more below" — and retires
 * itself at the end, which a scrollbar never does.
 */
function FadingScroll({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [atEnd, setAtEnd] = useState(true)

  const measure = () => {
    const el = ref.current
    if (!el) return
    setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 8)
  }

  // Measure once the content exists — a panel that fetches its numbers is short
  // on the first frame and tall on the second.
  useEffect(() => {
    measure()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const child of Array.from(el.children)) ro.observe(child)
    return () => ro.disconnect()
  })

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} onScroll={measure} className="no-scrollbar h-full overflow-y-auto px-6 py-6">
        {children}
      </div>
      {/* The fade goes to the PANEL's own tone, not to white. On a translucent
          surface a solid-white fade is a white bar sitting on frosted glass. */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-x-0 bottom-0 h-20 transition-opacity duration-240',
          atEnd ? 'opacity-0' : 'opacity-100',
        )}
        style={{
          background:
            'linear-gradient(to top, rgb(255 255 255 / 0.62) 8%, rgb(255 255 255 / 0) 100%)',
        }}
      />
    </div>
  )
}
