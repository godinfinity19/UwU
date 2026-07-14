'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import { Clapperboard, Rocket, Settings, Sparkles } from 'lucide-react'
import { NAV } from '@/components/nav-items'
import { ThemeToggle } from '@/components/theme-toggle'
import { AppearancePanel } from '@/components/appearance/appearance-panel'
import { cn } from '@/lib/utils'

/** Live Cairo date line ("الإثنين، ١٣ يوليو"). Client-only to avoid SSR mismatch. */
function useCairoDate() {
  const [date, setDate] = useState('')
  useEffect(() => {
    setDate(
      new Intl.DateTimeFormat('ar-EG', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'Africa/Cairo',
      }).format(new Date()),
    )
  }, [])
  return date
}

function ProfileCard({ userName }: { userName: string }) {
  const date = useCairoDate()
  const initial = userName.slice(0, 1).toUpperCase()
  const firstName = userName.split(' ')[0]
  return (
    <div className="mx-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between">
        <span className="gradient-brand flex h-11 w-11 items-center justify-center rounded-full text-base font-bold text-white shadow-glow">
          {initial}
        </span>
        <div className="flex items-center gap-1">
          <Link
            href="/assistant"
            title="المساعد الذكي"
            className="hover-lift flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-white/5 hover:text-fg"
          >
            <Sparkles className="h-4 w-4" />
          </Link>
          <Link
            href="/settings"
            title="الإعدادات"
            className="hover-lift flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-white/5 hover:text-fg"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </div>
      <p className="mt-3.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
        {date || ' '}
      </p>
      <p className="mt-1 text-base font-bold leading-snug text-fg">أهلًا بعودتك، {firstName} 👋</p>
    </div>
  )
}

function ProCtaCard() {
  return (
    <div className="mx-3 mb-3">
      <Link
        href="/settings"
        className="gradient-brand group relative flex items-center gap-3 overflow-hidden rounded-2xl p-3.5 text-white shadow-glow transition-transform duration-300 hover:-translate-y-0.5"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgb(255_255_255/0.25),transparent_60%)]"
        />
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 ring-1 ring-inset ring-white/30">
          <Rocket className="h-5 w-5" />
        </span>
        <div className="relative min-w-0">
          <p className="text-sm font-bold leading-tight">الوضع التلقائي الكامل</p>
          <p className="truncate text-[11px] text-white/80">اربط منصاتك وخلي المصنع يشتغل</p>
        </div>
      </Link>
    </div>
  )
}

export function Sidebar({
  userName = 'المالك',
  isAdmin = false,
}: {
  userName?: string
  isAdmin?: boolean
}) {
  const pathname = usePathname()
  return (
    // The aside is sticky + full-height; the padding creates the floating margin
    // so the panel reads as a rounded, contained card — not an edge-to-edge rail.
    <aside className="sticky top-0 hidden h-screen shrink-0 p-3 md:flex md:w-[17.5rem]">
      <div className="surface-chrome flex h-full w-full flex-col overflow-hidden rounded-[1.75rem] border border-white/10 shadow-card">
        <div className="flex items-center gap-2.5 px-5 pb-3 pt-5">
          <span className="gradient-brand flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-glow">
            <Clapperboard className="h-[18px] w-[18px]" />
          </span>
          <div>
            <p className="text-gradient-brand text-sm font-extrabold leading-tight">Reels Factory</p>
            <p className="text-[11px] text-muted">مركز أتمتة المحتوى</p>
          </div>
        </div>

        <ProfileCard userName={userName} />

        <nav className="mt-3 flex-1 space-y-1 overflow-y-auto px-3 py-1">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  // hover-lift animates the ps hover-slide (RTL-safe: logical padding).
                  'hover-lift group relative flex items-center gap-3 rounded-xl py-2.5 pe-3 ps-3 text-sm font-medium',
                  active ? 'text-brand' : 'text-muted hover:bg-white/5 hover:ps-4 hover:text-fg',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavPill"
                    className="absolute inset-0 rounded-xl bg-brand-soft ring-1 ring-inset ring-brand/25"
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                  >
                    {/* Gradient notch on the start edge marks the active page. */}
                    <span className="gradient-brand absolute inset-y-2 start-1 w-[3px] rounded-full" />
                  </motion.span>
                )}
                <Icon
                  className={cn(
                    'relative z-10 h-[18px] w-[18px] transition-[color,transform] duration-200',
                    !active && 'group-hover:scale-110 group-hover:text-brand',
                  )}
                />
                <span className="relative z-10">{item.label}</span>
              </Link>
            )
          })}
        </nav>

        <ProCtaCard />

        <div className="mx-3 mb-3 space-y-2">
          <ThemeToggle />
          {isAdmin && <AppearancePanel />}
        </div>

        <div className="px-5 pb-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-muted ring-1 ring-inset ring-border">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            النسخة 0.2 — المرحلة 2
          </span>
        </div>
      </div>
    </aside>
  )
}
