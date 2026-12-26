'use client'

import { AnimatePresence, motion } from 'framer-motion'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { cn } from '@/lib/cn'
import { EASE, REVEAL } from '@/lib/motion'
import { useT } from '@/lib/prefs'
import { takeReloadNotice } from '@/lib/reload-once'

import { UPDATED, popupFor, poseFor, type MascotEvent, type MascotPopup, type MascotTone, type Network } from './mascot-popup'
import { Uwu, type UwuState } from './Uwu'

export type { MascotEvent } from './mascot-popup'

/**
 * The mascot's voice: one popup in the corner, raised by a pose (`flash`) or
 * by an event from anywhere (`emitMascotEvent` — the workspace's toasts use it).
 * What it says and which pose it holds is decided in `mascot-popup.ts`.
 */

const MASCOT_EVENT = 'uwu:mascot-event'
const DEFAULT_DURATION_MS = 4200
const BACK_ONLINE_MS = 2800

/** Raise the popup from outside React's tree of the provider (the workspace's toasts). */
export function emitMascotEvent(event: MascotEvent): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<MascotEvent>(MASCOT_EVENT, { detail: event }))
}

const DOT: Record<MascotTone, string> = {
  ok: 'bg-success-lift',
  bad: 'bg-critical-lift',
  info: 'bg-info-lift',
  brand: 'bg-brand-lift',
}

/** Takes the popup away, from outside the provider's tree: what it says is over, or no longer true. */
export function hushMascot(): void {
  window.dispatchEvent(new CustomEvent<null>(MASCOT_EVENT, { detail: null }))
}

type MascotContextValue = {
  /** The pose now: the network first, then a flash, then the rest pose. */
  state: UwuState
  /** Show a pose and its popup for `durationMs` (0 keeps it until dismissed). */
  flash: (state: UwuState, durationMs?: number, words?: Pick<MascotEvent, 'title' | 'message' | 'copy'>) => void
  /** The pose to return to when nothing is happening. */
  setRestState: (state: UwuState) => void
}

const MascotContext = createContext<MascotContextValue | null>(null)

export function MascotProvider({ children, restState = 'welcome' }: { children: ReactNode; restState?: UwuState }) {
  const [rest, setRest] = useState<UwuState>(restState)
  const [event, setEvent] = useState<(MascotEvent & { id: number }) | null>(null)
  const network = useNetwork()
  const timer = useRef<number | null>(null)
  /** A key per popup, so two in the same millisecond still animate as two. */
  const sequence = useRef(0)

  const clearTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])

  const dismiss = useCallback(() => {
    clearTimer()
    setEvent(null)
  }, [clearTimer])

  const flash = useCallback<MascotContextValue['flash']>(
    (state, durationMs = DEFAULT_DURATION_MS, words) => {
      clearTimer()
      sequence.current += 1
      setEvent({ id: sequence.current, state, ...words })
      if (durationMs > 0) timer.current = window.setTimeout(dismiss, durationMs)
    },
    [clearTimer, dismiss],
  )

  useEffect(() => {
    const onEvent = (e: Event) => {
      if (!(e instanceof CustomEvent)) return
      const detail: MascotEvent | null = e.detail
      if (detail === null) dismiss()
      else if (detail.state) flash(detail.state, detail.durationMs, { title: detail.title, message: detail.message })
    }
    window.addEventListener(MASCOT_EVENT, onEvent)
    return () => window.removeEventListener(MASCOT_EVENT, onEvent)
  }, [flash, dismiss])

  useEffect(() => clearTimer, [clearTimer])
  useReloadNotice(flash)

  const state = poseFor(network, event, rest)
  const popup = useMemo(() => popupFor(network, event), [network, event])

  const value = useMemo<MascotContextValue>(() => ({ state, flash, setRestState: setRest }), [state, flash])

  return (
    <MascotContext.Provider value={value}>
      {children}
      <MascotPopupView popup={popup} onDismiss={dismiss} />
    </MascotContext.Provider>
  )
}

/** Says, once, that this page came back by itself on a new release: what was typed or pressed before it may be gone. */
function useReloadNotice(flash: MascotContextValue['flash']): void {
  useEffect(() => {
    if (takeReloadNotice()) flash('results', 0, { copy: UPDATED })
  }, [flash])
}

/** The browser's connection, with a short "back online" after an outage. */
function useNetwork(): Network {
  const [network, setNetwork] = useState<Network>('online')

  useEffect(() => {
    let recovery: number | null = null
    const offline = () => {
      if (recovery !== null) window.clearTimeout(recovery)
      setNetwork('offline')
    }
    const online = () => {
      if (recovery !== null) window.clearTimeout(recovery)
      setNetwork('recovered')
      recovery = window.setTimeout(() => setNetwork('online'), BACK_ONLINE_MS)
    }
    if (navigator.onLine === false) setNetwork('offline')
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      if (recovery !== null) window.clearTimeout(recovery)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [])

  return network
}

/**
 * The mascot floats on the page with no box around it, above a glass pill that
 * says what happened. A toast is read to assistive technology by the
 * workspace's live region and a sign-in form by its own, so only what nothing
 * else says is live here (`announce`) — one event, one announcement. The popup is its own
 * labelled landmark, so a screen reader can find it while it is open.
 */
function MascotPopupView({ popup, onDismiss }: { popup: MascotPopup | null; onDismiss: () => void }) {
  const t = useT()
  const title = popup ? (popup.title ?? t(popup.copy.title)) : ''
  const desc = popup ? (popup.message ?? (popup.copy.desc ? t(popup.copy.desc) : '')) : ''

  return (
    <AnimatePresence>
      {popup ? (
        /* `--reveal`, never `opacity`, on the aside: the bubble is glass, and a pane inside an
           element whose opacity animates blurs nothing until it ends (lib/motion.ts REVEAL, ADR-089) */
        <motion.aside
          key={popup.key}
          data-reveal
          aria-label={t('a11y.notification')}
          initial={{ [REVEAL]: 0, y: 28, scale: 0.88 }}
          animate={{ [REVEAL]: 1, y: 0, scale: 1 }}
          exit={{ [REVEAL]: 0, y: 18, scale: 0.92 }}
          transition={{ duration: 0.32, ease: EASE }}
          className="no-print pointer-events-none fixed bottom-5 end-5 z-[95] flex flex-col items-center sm:bottom-7 sm:end-7"
        >
          <motion.div
            animate={{ y: [0, -6, 0] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            className={cn('relative items-center justify-center', popup.copy.wordsOnlyOnPhone ? 'hidden sm:flex' : 'flex')}
          >
            <span aria-hidden className={cn('pointer-events-none absolute h-[120px] w-[120px] rounded-full opacity-25 blur-2xl', DOT[popup.copy.tone])} />
            <Uwu state={popup.pose} size={168} label={title} />
          </motion.div>

          <div
            role={popup.announce ? 'status' : undefined}
            className="sheet pointer-events-auto relative -mt-3 flex w-[308px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-card px-3.5 py-3">
            <span className="relative mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center">
              <span className={cn('h-2 w-2 rounded-full', DOT[popup.copy.tone])} />
              <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-ink-900/15" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow">{t(popup.copy.badge)}</span>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label={t('action.close')}
                  className="rounded-full px-1 text-xs text-ink-600 transition-colors hover:bg-ink-900/5 hover:text-ink-900"
                >
                  ×
                </button>
              </div>
              <p className="mt-0.5 text-body font-semibold leading-snug text-ink-900">{title}</p>
              {desc ? <p className="mt-0.5 text-xs leading-relaxed text-ink-600">{desc}</p> : null}
            </div>
          </div>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  )
}

/** The mascot's pose and its two controls; only inside `<MascotProvider>` (the root layout). */
export function useMascot(): MascotContextValue {
  const ctx = useContext(MascotContext)
  if (!ctx) throw new Error('useMascot must be used inside <MascotProvider>')
  return ctx
}
