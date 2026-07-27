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
 * The drawer floats above content, so it uses `.overlay-glass` (Vision UI's
 * `menu` gradient plus its deep overlay shadow); the items inside repeat the
 * sidenav grammar — a solid #1a1f37 tile with a gradient icon well when active.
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
        className="card hover-lift flex h-11 w-11 items-center justify-center rounded-md text-fg hover:shadow-glow"
      >
        <Menu className="h-5 w-5" />
      </button>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.aside
              // `start-0` resolves to the same edge as the old `right-0` in this
              // RTL app (so the framer x:'100%' slide is unchanged) — but the
              // radius must be on the INNER edge, which is `e`, not `s`.
              className="overlay-glass fixed start-0 top-0 z-50 flex h-[100dvh] w-[86%] max-w-[300px] flex-col overflow-hidden rounded-e-card"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            >
              <div className="flex items-center justify-between border-b border-border/40 px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="bg-gradient-info flex h-9 w-9 items-center justify-center rounded-md text-white shadow-glow">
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
                  className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-fg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Nested inside the drawer material → `.card-static`, so the
                  glowing ring stays a once-per-surface signature. */}
              <div className="card card-static mx-3 mt-3 p-4">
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
                        'flex items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
                        active ? 'bg-card2 text-fg shadow-sm' : 'text-muted hover:text-fg',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                          active ? 'bg-gradient-info text-white shadow-glow' : 'bg-card2 text-muted',
                        )}
                      >
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      {item.label}
                    </Link>
                  )
                })}
              </nav>

              <div className="p-3">
                <Link
                  href="/settings"
                  className="bg-gradient-brand flex items-center gap-3 rounded-card p-3.5 shadow-lg transition-shadow hover:shadow-glow"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/20 text-white">
                    <Rocket className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-tight text-white">
                      الوضع التلقائي الكامل
                    </p>
                    <p className="truncate text-xs text-white/75">اربط منصاتك وخلي المصنع يشتغل</p>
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
