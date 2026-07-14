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
 * Sticky translucent navigation for the public landing page.
 * Transparent at the top; gains a frosted background once the page scrolls.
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
        'fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,box-shadow] duration-300',
        isScrolled
          ? 'border-b border-border/70 bg-bg/80 shadow-card backdrop-blur-xl'
          : 'border-b border-transparent bg-transparent',
      )}
    >
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <span className="gradient-brand flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-glow">
            <Clapperboard className="h-5 w-5" />
          </span>
          <span className="text-lg font-extrabold tracking-tight">مصنع الريلز</span>
        </Link>

        <div className="hidden items-center gap-7 md:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-muted transition-colors hover:text-fg"
            >
              {link.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          {isAuthed ? (
            <GradientCta href="/overview">دخول للوحة التحكم</GradientCta>
          ) : (
            <>
              <GhostCta href="/login" className="hidden sm:inline-flex">
                تسجيل الدخول
              </GhostCta>
              <GradientCta href="/login?mode=signup">ابدأ مجانًا</GradientCta>
            </>
          )}
        </div>
      </nav>
    </motion.header>
  )
}
