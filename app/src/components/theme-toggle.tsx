'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Light/Dark segmented control (the pill at the sidebar's bottom). Vision UI
 * (ADR-035) is a DARK system, so DARK is the default and light is the explicit
 * opt-in — the inverse of the previous design. Only that opt-in is persisted:
 * `localStorage['rf-theme'] === 'light'` is the single non-default state, which
 * is exactly what the pre-paint script in the root layout tests (no FOUC).
 * Choosing light sets `data-theme="light"` on <html>, flipping the token block
 * in globals.css.
 *
 * The selected cell carries the info blue→cyan gradient — the same "selected"
 * fill the chip grammar uses.
 */

type Theme = 'dark' | 'light'
const STORAGE_KEY = 'rf-theme'

function applyTheme(theme: Theme): void {
  if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light')
  else document.documentElement.removeAttribute('data-theme')
}

export function ThemeToggle({ className }: { className?: string }): JSX.Element {
  const [theme, setTheme] = useState<Theme>('dark')

  // Hydrate from the persisted choice (the html attribute is already correct).
  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === 'light') setTheme('light')
    } catch {
      /* storage blocked — stay on dark */
    }
  }, [])

  const choose = (next: Theme): void => {
    setTheme(next)
    applyTheme(next)
    try {
      // Dark is the default, so it is stored as the absence of a preference.
      if (next === 'light') window.localStorage.setItem(STORAGE_KEY, next)
      else window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* storage blocked — theme still applies for this session */
    }
  }

  const segment = (value: Theme, label: string, Icon: typeof Sun) => (
    <button
      type="button"
      onClick={() => choose(value)}
      aria-pressed={theme === value}
      className={cn(
        'flex flex-1 items-center justify-center gap-1.5 rounded-pill px-3 py-2 text-xs font-semibold transition-colors duration-200',
        theme === value ? 'bg-gradient-info text-white shadow-sm' : 'text-muted hover:text-fg',
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  )

  return (
    <div
      role="group"
      aria-label="مظهر الواجهة"
      className={cn(
        'flex items-center gap-1 rounded-pill bg-card2 p-1 ring-1 ring-inset ring-border/50',
        className,
      )}
    >
      {segment('dark', 'داكن', Moon)}
      {segment('light', 'فاتح', Sun)}
    </div>
  )
}
