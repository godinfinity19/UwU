'use client'

/**
 * Live "Appearance" state for the whole app: the glass-transparency multiplier
 * and the background (the flat parchment canvas / a picture / a flat color). It
 * is the single source of truth the AppearancePanel writes and AppBackdrop reads.
 *
 * Everything persists to localStorage and is applied to <html> as CSS
 * variables + a `data-bg` attribute, so the look survives reloads. The same
 * values are applied pre-paint by an inline script in the root layout (no
 * flash); this provider re-applies them and keeps them in sync at runtime.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type BgMode = 'pillar' | 'image' | 'solid'

export interface AppearanceState {
  /** Glass transparency multiplier (persisted preference; the «Apple» chrome
   *  frosts at a fixed parchment alpha). 1 = default. */
  glass: number
  /** What fills the backdrop behind the frosted chrome. */
  bgMode: BgMode
  /** A custom background image as a data: URL, or null for the flat parchment canvas. */
  bgImage: string | null
}

interface AppearanceContextValue extends AppearanceState {
  setGlass: (value: number) => void
  setBgMode: (mode: BgMode) => void
  setBgImage: (dataUrl: string | null) => void
  reset: () => void
  ready: boolean
}

export const GLASS_MIN = 0.3
export const GLASS_MAX = 1.6
const DEFAULTS: AppearanceState = { glass: 1, bgMode: 'pillar', bgImage: null }

const KEY_GLASS = 'rf-glass'
const KEY_BG_MODE = 'rf-bg-mode'
const KEY_BG_IMAGE = 'rf-bg-image'

const AppearanceContext = createContext<AppearanceContextValue | null>(null)

function clampGlass(value: number): number {
  if (!Number.isFinite(value)) return DEFAULTS.glass
  return Math.min(GLASS_MAX, Math.max(GLASS_MIN, value))
}

function isBgMode(value: string | null): value is BgMode {
  return value === 'pillar' || value === 'image' || value === 'solid'
}

/** Apply one field to <html> so CSS reflects it immediately. */
function applyGlass(value: number): void {
  document.documentElement.style.setProperty('--glass', String(value))
}
function applyBgMode(mode: BgMode): void {
  document.documentElement.setAttribute('data-bg', mode)
}
function applyBgImage(dataUrl: string | null): void {
  if (dataUrl) document.documentElement.style.setProperty('--app-bg-image', `url(${dataUrl})`)
  else document.documentElement.style.removeProperty('--app-bg-image')
}

export function AppearanceProvider({ children }: { children: ReactNode }): JSX.Element {
  const [state, setState] = useState<AppearanceState>(DEFAULTS)
  const [ready, setReady] = useState(false)

  // Hydrate from localStorage on mount (the pre-paint script already applied
  // these to the DOM; this just syncs React state so the panel shows them).
  useEffect(() => {
    try {
      const glassRaw = window.localStorage.getItem(KEY_GLASS)
      const modeRaw = window.localStorage.getItem(KEY_BG_MODE)
      const imageRaw = window.localStorage.getItem(KEY_BG_IMAGE)
      setState({
        glass: glassRaw != null ? clampGlass(Number(glassRaw)) : DEFAULTS.glass,
        bgMode: isBgMode(modeRaw) ? modeRaw : DEFAULTS.bgMode,
        bgImage: imageRaw && imageRaw.startsWith('data:') ? imageRaw : null,
      })
    } catch {
      /* storage blocked — keep defaults */
    }
    setReady(true)
  }, [])

  const setGlass = useCallback((value: number) => {
    const clamped = clampGlass(value)
    setState((s) => ({ ...s, glass: clamped }))
    applyGlass(clamped)
    try {
      window.localStorage.setItem(KEY_GLASS, String(clamped))
    } catch {
      /* ignore */
    }
  }, [])

  const setBgMode = useCallback((mode: BgMode) => {
    setState((s) => ({ ...s, bgMode: mode }))
    applyBgMode(mode)
    try {
      window.localStorage.setItem(KEY_BG_MODE, mode)
    } catch {
      /* ignore */
    }
  }, [])

  const setBgImage = useCallback((dataUrl: string | null) => {
    setState((s) => ({ ...s, bgImage: dataUrl }))
    applyBgImage(dataUrl)
    try {
      if (dataUrl) window.localStorage.setItem(KEY_BG_IMAGE, dataUrl)
      else window.localStorage.removeItem(KEY_BG_IMAGE)
    } catch {
      /* quota exceeded or blocked — the in-memory value still applies this session */
    }
  }, [])

  const reset = useCallback(() => {
    setState(DEFAULTS)
    applyGlass(DEFAULTS.glass)
    applyBgMode(DEFAULTS.bgMode)
    applyBgImage(null)
    try {
      window.localStorage.removeItem(KEY_GLASS)
      window.localStorage.removeItem(KEY_BG_MODE)
      window.localStorage.removeItem(KEY_BG_IMAGE)
    } catch {
      /* ignore */
    }
  }, [])

  const value = useMemo<AppearanceContextValue>(
    () => ({ ...state, setGlass, setBgMode, setBgImage, reset, ready }),
    [state, setGlass, setBgMode, setBgImage, reset, ready],
  )

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
}

export function useAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext)
  if (!ctx) throw new Error('useAppearance must be used within <AppearanceProvider>')
  return ctx
}
