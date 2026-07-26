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
 * «Apple» global-nav (ADR-033): a slim 44px near-black bar pinned to the top,
 * carrying 12px links and the persistent primary CTA. Scrolling only reveals a
 * hairline — no lift, no shadow, no material swap.
 *
 * It paints with `bg-tile` rather than the `.tile-dark` utility on purpose:
 * that utility recolours every descendant <a> to Sky Link Blue, which is right
 * for inline copy links inside a tile but wrong for the nav's pill CTAs.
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
        'fixed inset-x-0 top-0 z-50 bg-tile text-white transition-colors duration-300',
        isScrolled ? 'border-b border-white/10' : 'border-b border-transparent',
      )}
    >
      <nav className="mx-auto flex h-11 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-white">
          <Clapperboard className="h-4 w-4" />
          <span className="text-sm font-semibold">مصنع الريلز</span>
        </Link>

        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-xs text-white/70 transition-colors hover:text-white"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {isAuthed ? (
            <GradientCta href="/overview" className="px-4 py-1.5 text-xs">
              دخول للوحة التحكم
            </GradientCta>
          ) : (
            <>
              {/* Sky Link Blue, not Action Blue: the outline pill has to stay
                  AA-legible against the near-black bar. */}
              <GhostCta
                href="/login"
                className="hidden border-brand-dark px-4 py-1.5 text-xs text-brand-dark sm:inline-flex"
              >
                تسجيل الدخول
              </GhostCta>
              <GradientCta href="/login?mode=signup" className="px-4 py-1.5 text-xs">
                ابدأ مجانًا
              </GradientCta>
            </>
          )}
        </div>
      </nav>
    </motion.header>
  )
}
