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
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-fg transition hover:border-brand/40"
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
              className="fixed right-0 top-0 z-50 flex h-[100dvh] w-[86%] max-w-[300px] flex-col border-s border-border bg-surface"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            >
              <div className="flex items-center justify-between px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="gradient-brand flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-glow">
                    <Clapperboard className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    <p className="text-gradient-brand text-sm font-extrabold leading-tight">
                      Reels Factory
                    </p>
                    <p className="text-[11px] text-muted">مركز أتمتة المحتوى</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-white/5 hover:text-fg"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mx-3 rounded-2xl border border-border bg-card p-3">
                <p className="truncate text-sm font-bold text-fg">أهلًا، {userName.split(' ')[0]} 👋</p>
                {email && <p className="ltr truncate text-[11px] text-muted">{email}</p>}
              </div>

              <nav className="mt-3 flex-1 space-y-1 overflow-y-auto px-3 pb-3">
                {NAV.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
                  const Icon = item.icon
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition',
                        active
                          ? 'bg-brand-soft text-brand ring-1 ring-inset ring-brand/25'
                          : 'text-muted hover:bg-white/5 hover:text-fg',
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
                  className="gradient-brand flex items-center gap-3 rounded-2xl p-3 text-white shadow-glow"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 ring-1 ring-inset ring-white/30">
                    <Rocket className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-tight">الوضع التلقائي الكامل</p>
                    <p className="truncate text-[11px] text-white/80">اربط منصاتك وخلي المصنع يشتغل</p>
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
