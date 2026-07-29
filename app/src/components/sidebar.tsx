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
    <div className="card mx-3 p-4">
      <div className="flex items-start justify-between">
        {/* Avatar is an info-gradient well with a white glyph — the same
            icon-well material Vision UI uses across its sidenav. */}
        <span className="bg-gradient-info flex h-11 w-11 items-center justify-center rounded-md text-base font-semibold text-white shadow-glow">
          {initial}
        </span>
        <div className="flex items-center gap-1">
          <Link
            href="/assistant"
            title="المساعد الذكي"
            className="hover-lift flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-card2 hover:text-brand-dark"
          >
            <Sparkles className="h-4 w-4" />
          </Link>
          <Link
            href="/settings"
            title="الإعدادات"
            className="hover-lift flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-card2 hover:text-brand-dark"
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </div>
      <p className="mt-3.5 text-2xs font-semibold text-muted">{date || ' '}</p>
      <p className="mt-1 text-base font-semibold leading-snug text-fg">
        أهلًا بعودتك، {firstName} 👋
      </p>
    </div>
  )
}

function ProCtaCard() {
  return (
    <div className="mx-3 mb-3">
      {/* A saturated promo tile closing the sidenav: brand fill, translucent
          white icon well, white copy.

          SOLID brand-600, not `bg-gradient-brand`. The gradient runs #D9542B →
          #FF8A5C, and white on those measures ~4.0:1 falling to ~2.6:1 at the
          light end — below AA for the 11.5px label below. brand-600 is the
          system's text-safe brand step and puts white back at ~5.4:1. The
          gradient stays correct behind icons and large type; it is small text
          on top of it that fails. */}
      <Link
        href="/settings"
        className="hover-lift flex items-center gap-3 rounded-card bg-brand-600 p-3.5 shadow-lg hover:shadow-glow"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/20 text-white">
          <Rocket className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight text-white">الوضع التلقائي الكامل</p>
          <p className="truncate text-xs text-white/75">اربط منصاتك وخلي المصنع يشتغل</p>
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
    // Vision UI (ADR-035) floats its sidenav: a rounded, blurred gradient rail
    // inset from the viewport edge, carrying the signature glowing hairline —
    // never a flat panel welded to the page edge.
    <aside className="sticky top-0 hidden h-screen shrink-0 md:flex md:w-[17.5rem] md:p-3">
      <div className="surface-sidenav ring-gradient flex h-full w-full flex-col overflow-hidden rounded-card">
        <div className="mb-2 flex items-center gap-2.5 border-b border-border/40 px-5 pb-4 pt-6">
          <span className="bg-gradient-info flex h-9 w-9 items-center justify-center rounded-md text-white shadow-glow">
            <Clapperboard className="h-[18px] w-[18px]" />
          </span>
          <div>
            {/* The block stays in RTL flow so it aligns with the Arabic
                subtitle; only the Latin wordmark is isolated. */}
            <p className="font-display text-sm font-semibold leading-tight text-fg">
              <span className="ltr">Reels Factory</span>
            </p>
            <p className="text-xs text-muted">مركز أتمتة المحتوى</p>
          </div>
        </div>

        <ProfileCard userName={userName} />

        <nav className="mt-4 flex-1 space-y-1 overflow-y-auto px-3 py-1">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
                  active ? 'text-fg' : 'text-muted hover:text-fg',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavPill"
                    // The Vision UI active nav item is a solid sidenav-button
                    // tile (#1a1f37) sliding under the label — the fill IS the
                    // selection cue, paired with the gradient icon well below.
                    className="absolute inset-0 rounded-lg bg-card2 shadow-sm"
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                  />
                )}
                <span
                  className={cn(
                    'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors',
                    active ? 'bg-gradient-info text-white shadow-glow' : 'bg-card2 text-muted',
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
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

        <div className="px-5 pb-5">
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-card2 px-2.5 py-1 text-xs text-muted ring-1 ring-inset ring-border/50">
            <span className="h-1.5 w-1.5 rounded-full bg-success-fill" />
            النسخة 0.2 — المرحلة 2
          </span>
        </div>
      </div>
    </aside>
  )
}
