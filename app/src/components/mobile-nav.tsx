'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { Clapperboard, Menu, Rocket, X } from 'lucide-react'
import { NAV } from '@/components/nav-items'
import { cn } from '@/lib/utils'

/**
 * Mobile navigation: a hamburger button (hidden on md+) that opens a right-side
 * drawer with the primary nav. The desktop sidebar is `hidden md:flex`, so this
 * is the ONLY navigation on phones. Closes on route change, backdrop tap, or ✕.
 *
 * The drawer floats above content, so it uses `.overlay-glass` (the one place a
 * separation shadow is allowed); everything inside follows the card/pill grammar.
 */
export function MobileNav({ userName = 'المالك', email = '' }: { userName?: string; email?: string }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)

  // Close whenever the route changes (a nav link was tapped).
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  // Lock body scroll while the drawer is open.
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="فتح القائمة"
        className="card flex h-11 w-11 items-center justify-center rounded-full text-fg transition-colors hover:border-brand/40"
      >
        <Menu className="h-5 w-5" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-black/60"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.aside
              // `start-0` resolves to the same edge as the old `right-0` in this
              // RTL app (so the framer x:'100%' slide is unchanged) — but the
              // radius must be on the INNER edge, which is `e`, not `s`.
              className="overlay-glass fixed start-0 top-0 z-50 flex h-[100dvh] w-[86%] max-w-[300px] flex-col overflow-hidden rounded-e-2xl"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            >
              <div className="flex items-center justify-between px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-soft text-brand">
                    <Clapperboard className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    {/* Block stays RTL so it aligns with the Arabic subtitle. */}
                    <p className="font-display text-sm font-semibold leading-tight text-fg">
                      <span className="ltr">Reels Factory</span>
                    </p>
                    <p className="text-xs text-muted">مركز أتمتة المحتوى</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-card2 hover:text-fg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="card mx-3 p-4">
                <p className="truncate text-sm font-semibold text-fg">
                  أهلًا، {userName.split(' ')[0]} 👋
                </p>
                {email && (
                  <p className="truncate text-xs text-muted">
                    <span className="ltr">{email}</span>
                  </p>
                )}
              </div>

              <nav className="mt-4 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
                {NAV.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
                  const Icon = item.icon
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-3 rounded-pill px-3 py-3 text-sm font-medium transition-colors',
                        active
                          ? // Outline + wash, so selection is not colour-only.
                            'bg-brand-soft text-brand ring-1 ring-inset ring-brand'
                          : 'text-muted hover:bg-card2 hover:text-fg',
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {item.label}
                    </Link>
                  )
                })}
              </nav>

              <div className="p-3">
                <Link
                  href="/settings"
                  className="card flex items-center gap-3 p-3.5 transition-colors hover:border-brand/40"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand">
                    <Rocket className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight text-fg">
                      الوضع التلقائي الكامل
                    </p>
                    <p className="truncate text-xs text-muted">اربط منصاتك وخلي المصنع يشتغل</p>
                  </div>
                </Link>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
