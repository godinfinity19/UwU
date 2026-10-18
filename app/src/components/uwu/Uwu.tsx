'use client'

import React, { useEffect, useState } from 'react'

export type UwuState =
  | 'welcome'
  | 'working'
  | 'success'
  | 'problem'
  | 'login'
  | 'payment_done'
  | 'subscription'
  | 'offers'
  | 'email'
  | 'connect_accounts'
  | 'n8n_problem'
  | 'zapier_problem'
  | 'albato_problem'
  | 'factory_problem'
  | 'results'
  | 'project_success'
  | 'error404'
  | 'ai_idle'
  | 'ai_listening'
  | 'ai_thinking'
  | 'ai_speaking'
  | 'ai_error'

export interface UwuProps {
  state?: UwuState
  size?: number
  label?: string
  src?: string
  className?: string
}

declare global {
  interface Window {
    UWU_STATUS_SRC?: string
    UWU_STATUS_FORMAT?: 'webm' | 'webp' | 'png'
  }
}

interface NetworkInformationLike {
  saveData?: boolean
}

function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection
  return Boolean(conn?.saveData)
}

function canPlayAlphaWebm(): boolean {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return true
  const ua = navigator.userAgent || ''
  const isAppleWebKit =
    /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua)
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (isAppleWebKit || isIOS) return false
  const v = document.createElement('video')
  return Boolean(
    v.canPlayType &&
      (v.canPlayType('video/webm; codecs="vp9"') || v.canPlayType('video/webm')),
  )
}

const prefetchedUrls = new Set<string>()

/**
 * Prefetch a mascot state loop on user intent (e.g., checkout button hover/focus
 * or AI chat input focus) inside `requestIdleCallback`.
 */
export function prefetchUwuState(
  state: UwuState,
  size = 256,
  baseSrc = '/uwu/loops/',
): void {
  if (typeof window === 'undefined' || isSaveDataEnabled()) return

  const schedule =
    typeof window.requestIdleCallback === 'function'
      ? window.requestIdleCallback.bind(window)
      : (cb: () => void) => window.setTimeout(cb, 120)

  schedule(() => {
    const cleanBase = baseSrc.endsWith('/') ? baseSrc : `${baseSrc}/`
    if (canPlayAlphaWebm()) {
      const suffix = size <= 256 ? '-256' : ''
      const href = `${cleanBase}${state}${suffix}.webm`
      if (prefetchedUrls.has(href)) return
      prefetchedUrls.add(href)
      const link = document.createElement('link')
      link.rel = 'prefetch'
      link.href = href
      link.as = 'video'
      document.head.appendChild(link)
    } else {
      const href = `${cleanBase}${state}.webp`
      if (prefetchedUrls.has(href)) return
      prefetchedUrls.add(href)
      const img = new Image()
      img.src = href
    }
  })
}

/**
 * `<Uwu />` — React wrapper around the `<uwu-status>` Web Component.
 * Reserves exact square dimensions on first SSR paint (CLS = 0) and respects
 * `navigator.connection.saveData` and `prefers-reduced-motion`.
 */
export function Uwu({
  state = 'welcome',
  size = 160,
  label,
  src = '/uwu/loops/',
  className,
}: UwuProps) {
  const [effectiveSize, setEffectiveSize] = useState<number>(size)

  useEffect(() => {
    if (isSaveDataEnabled()) {
      setEffectiveSize(Math.min(size, 120))
      if (!canPlayAlphaWebm()) {
        window.UWU_STATUS_FORMAT = 'webp'
      }
    } else {
      setEffectiveSize(size)
    }
  }, [size])

  const style: React.CSSProperties & Record<'--uwu-size', string> = {
    '--uwu-size': `${effectiveSize}px`,
    width: `${effectiveSize}px`,
    height: `${effectiveSize}px`,
  }

  return React.createElement('uwu-status', {
    state,
    size: String(effectiveSize),
    src,
    ...(label ? { label } : {}),
    className,
    style,
  })
}
