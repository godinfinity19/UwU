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
        {/* Avatar reads as the quietest possible Action Blue: a soft wash with
            accent glyph, which stays AA in both the light and dark token sets. */}
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-base font-semibold text-brand">
          {initial}
        </span>
        <div className="flex items-center gap-1">
          <Link
            href="/assistant"
            title="المساعد الذكي"
            className="hover-lift flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-card2 hover:text-fg"
          >
            <Sparkles className="h-4 w-4" />
          </Link>
          <Link
            href="/settings"
            title="الإعدادات"
            className="hover-lift flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-card2 hover:text-fg"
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
      {/* Deference: the promo is a hairline card, not a saturated accent block —
          the only Action Blue is the icon mark and it carries the invitation. */}
      <Link
        href="/settings"
        className="card hover-lift flex items-center gap-3 p-3.5 hover:border-brand/40"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand">
          <Rocket className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight text-fg">الوضع التلقائي الكامل</p>
          <p className="truncate text-xs text-muted">اربط منصاتك وخلي المصنع يشتغل</p>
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
    // sub-nav-frosted (ADR-033): a full-height frosted parchment rail separated
    // from the content by a single hairline on its inline-end edge — no shadow.
    <aside className="sticky top-0 hidden h-screen shrink-0 md:flex md:w-[17.5rem]">
      <div className="surface-chrome flex h-full w-full flex-col overflow-hidden border-e border-border">
        <div className="flex items-center gap-2.5 px-5 pb-4 pt-6">
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand-soft text-brand">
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
                  // hover-lift now carries colour transitions only (no movement).
                  'hover-lift relative flex items-center gap-3 rounded-pill px-3 py-3 text-sm font-medium',
                  active ? 'text-brand' : 'text-muted hover:bg-card2 hover:text-fg',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavPill"
                    // Selected state follows the spec's chip grammar: an Action
                    // Blue outline plus the faintest wash. The wash alone is
                    // invisible against the frosted rail, which would leave
                    // colour as the only cue.
                    className="absolute inset-0 rounded-pill bg-brand-soft ring-1 ring-inset ring-brand"
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                  />
                )}
                <Icon className="relative z-10 h-[18px] w-[18px]" />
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
          <span className="inline-flex items-center gap-1.5 rounded-pill bg-card2 px-2.5 py-1 text-xs text-muted ring-1 ring-inset ring-border">
            <span className="h-1.5 w-1.5 rounded-full bg-success-fill" />
            النسخة 0.2 — المرحلة 2
          </span>
        </div>
      </div>
    </aside>
  )
}
