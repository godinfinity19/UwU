'use client'

import Link from 'next/link'
import { useState } from 'react'
import { motion, useMotionValueEvent, useScroll } from 'framer-motion'
import { Clapperboard } from 'lucide-react'
import { cn } from '@/lib/utils'
import { EASE } from './ease'
import { GhostCta, GradientCta } from './cta'

const NAV_LINKS = [
  { href: '#features', label: 'المميزات' },
  { href: '#how', label: 'كيف يعمل' },
  { href: '#pricing', label: 'الأسعار' },
] as const

const SCROLL_THRESHOLD_PX = 8

/**
 * «Vision UI» global nav (ADR-035): a slim bar floating over the navy cover
 * gradient, painted with `.surface-chrome` — the system's near-invisible white
 * navbar sheen plus a 42px backdrop blur, exactly the material the dashboard
 * topbar uses. Scrolling only deepens it with a hairline; the bar never swaps
 * material or lifts.
 */
export function MarketingNav({ isAuthed }: { isAuthed: boolean }) {
  const [isScrolled, setIsScrolled] = useState(false)
  const { scrollY } = useScroll()
  useMotionValueEvent(scrollY, 'change', (y) => setIsScrolled(y > SCROLL_THRESHOLD_PX))

  return (
    <motion.header
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: EASE }}
      className={cn(
        'surface-chrome fixed inset-x-0 top-0 z-50 text-fg transition-colors duration-300',
        isScrolled ? 'border-b border-border/50' : 'border-b border-transparent',
      )}
    >
      {/* 64px bar so the CTA pair can keep a 44px touch target. */}
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-fg">
          {/* The wordmark sits on the info-gradient mark, Vision UI's brand tile. */}
          <span className="bg-gradient-info flex h-8 w-8 items-center justify-center rounded-md text-white">
            <Clapperboard className="h-4 w-4" />
          </span>
          <span className="text-sm font-bold">مصنع الريلز</span>
        </Link>

        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm text-muted transition-colors hover:text-fg"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {isAuthed ? (
            <GradientCta href="/overview" className="px-5 py-3 text-sm">
              دخول للوحة التحكم
            </GradientCta>
          ) : (
            <>
              <GhostCta href="/login" className="hidden px-5 py-3 text-sm sm:inline-flex">
                تسجيل الدخول
              </GhostCta>
              <GradientCta href="/login?mode=signup" className="px-5 py-3 text-sm">
                ابدأ مجانًا
              </GradientCta>
            </>
          )}
        </div>
      </nav>
    </motion.header>
  )
}
