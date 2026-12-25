'use client'

import React, { useEffect, useState } from 'react'

import { canPlayAlphaWebm } from '@/lib/media/alpha-video'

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
