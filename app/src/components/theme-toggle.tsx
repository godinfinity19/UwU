'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Light/Dark segmented control (the pill at the sidebar's bottom). Default is
 * LIGHT — the «Apple» system is light-dominant (ADR-033); the choice persists in
 * localStorage and is applied pre-paint by the inline script in the root layout
 * (no FOUC). Choosing dark sets `data-theme="dark"` on <html>, which flips the
 * token block in globals.css.
 *
 * Selection is signalled the same way as the sidebar nav: Action Blue text on
 * the faintest brand wash, never a saturated filled cell.
 */

type Theme = 'dark' | 'light'
const STORAGE_KEY = 'rf-theme'

function applyTheme(theme: Theme): void {
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark')
  else document.documentElement.removeAttribute('data-theme')
}

export function ThemeToggle({ className }: { className?: string }): JSX.Element {
  const [theme, setTheme] = useState<Theme>('light')

  // Hydrate from the persisted choice (the html attribute is already correct).
  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === 'dark') setTheme('dark')
    } catch {
      /* storage blocked — stay on light */
    }
  }, [])

  const choose = (next: Theme): void => {
    setTheme(next)
    applyTheme(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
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
        theme === value
          ? 'bg-brand-soft text-brand ring-1 ring-inset ring-border'
          : 'text-muted hover:text-fg',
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
        'flex items-center gap-1 rounded-pill bg-card2 p-1 ring-1 ring-inset ring-border',
        className,
      )}
    >
      {segment('light', 'فاتح', Sun)}
      {segment('dark', 'داكن', Moon)}
    </div>
  )
}
