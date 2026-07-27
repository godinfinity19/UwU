'use client'

import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { HOME_ZONE, ZONES, timeInZone, zoneOffset } from '@/lib/time/zones'

/**
 * Live MENA world clock for the header: a Cairo pill that ticks every second,
 * expanding into the full zone list (each country with its own zone + offset).
 * The list floats above content, so it is an `.overlay-glass` popover (Vision
 * UI's `menu` gradient); the home row is marked with the quiet blue wash and a
 * cyan label rather than a saturated fill.
 */
export function WorldClock() {
  const [now, setNow] = useState<Date | null>(null) // null until mounted (SSR-safe)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="التوقيتات"
        aria-expanded={open}
        className={cn(
          'inline-flex min-h-[38px] items-center gap-2 rounded-pill border border-border/60 bg-white/5 px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-brand',
          open && 'border-brand bg-brand-soft',
        )}
      >
        <Clock className="h-[18px] w-[18px] text-brand-dark" />
        <span>🇪🇬</span>
        <span className="ltr tnum">{now ? timeInZone(HOME_ZONE, now) : '--:--:--'}</span>
      </button>

      <AnimatePresence>
        {open && now && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overlay-glass absolute start-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-card"
          >
            <div className="border-b border-border/50 px-4 py-3">
              <p className="text-sm font-semibold text-fg">توقيتات المنطقة</p>
            </div>
            <div className="p-2">
              {ZONES.map((z) => (
                <div
                  key={z.id}
                  className={cn(
                    'flex items-center justify-between rounded-md px-2.5 py-2',
                    z.isHome && 'bg-brand-soft ring-1 ring-inset ring-brand/40',
                  )}
                >
                  <span className="flex items-center gap-2 text-sm">
                    <span>{z.flag}</span>
                    <span className={cn('font-medium', z.isHome ? 'text-brand-dark' : 'text-fg')}>
                      {z.labelAr}
                    </span>
                    <span className="ltr text-2xs text-muted">{zoneOffset(z.id, now)}</span>
                  </span>
                  <span className="ltr tnum text-sm font-semibold text-fg">
                    {timeInZone(z.id, now)}
                  </span>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
