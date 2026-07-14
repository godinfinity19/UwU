'use client'

import { MotionConfig } from 'framer-motion'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { formatCurrency, type Currency } from '@/lib/utils'

interface CurrencyContextValue {
  currency: Currency
  setCurrency: (c: Currency) => void
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null)

const STORAGE_KEY = 'rf.currency'

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [currency, setCurrencyState] = useState<Currency>('USD')

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'USD' || saved === 'EGP') setCurrencyState(saved)
  }, [])

  function setCurrency(c: Currency) {
    setCurrencyState(c)
    window.localStorage.setItem(STORAGE_KEY, c)
  }

  return (
    <CurrencyContext.Provider value={{ currency, setCurrency }}>
      {/* Global motion policy: honor the OS "reduce motion" setting for every
          framer-motion animation in the app (CSS media query can't reach JS). */}
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </CurrencyContext.Provider>
  )
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext)
  if (!ctx) throw new Error('useCurrency must be used inside <CurrencyProvider>')
  return ctx
}

/** Renders a USD amount in the currently selected display currency. */
export function Money({ amountUsd }: { amountUsd: number }) {
  const { currency } = useCurrency()
  return <span className="ltr inline-block">{formatCurrency(amountUsd, currency)}</span>
}
