'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { motion } from 'framer-motion'
import {
  BarChart3,
  Calendar,
  Clapperboard,
  LayoutDashboard,
  Lightbulb,
  PlugZap,
  Settings,
  Sparkles,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

const NAV: NavItem[] = [
  { href: '/overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { href: '/ideas', label: 'الأفكار', icon: Lightbulb },
  { href: '/pipeline', label: 'خط الإنتاج', icon: Clapperboard },
  { href: '/calendar', label: 'التقويم', icon: Calendar },
  { href: '/analytics', label: 'التحليلات', icon: BarChart3 },
  { href: '/tools', label: 'الأدوات والتكاليف', icon: Wrench },
  { href: '/profile', label: 'ملف المحتوى', icon: UserRound },
  { href: '/connections', label: 'الاتصال والحسابات', icon: PlugZap },
  { href: '/settings', label: 'الإعدادات', icon: Settings },
  { href: '/assistant', label: 'المساعد الذكي', icon: Sparkles },
]

export function Sidebar() {
  const pathname = usePathname()
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-e border-border bg-surface md:flex">
      <div className="flex items-center gap-2 px-5 py-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-lg text-white">
          🎬
        </span>
        <div>
          <p className="text-sm font-bold leading-tight">Reels Factory</p>
          <p className="text-[11px] text-muted">مركز أتمتة المحتوى</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-2">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
          const Icon = item.icon
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition',
                active ? 'text-brand' : 'text-muted hover:bg-bg hover:text-fg',
              )}
            >
              {active && (
                <motion.span
                  layoutId="activeNavPill"
                  className="absolute inset-0 rounded-lg bg-brand-soft"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
              <Icon className="relative z-10 h-[18px] w-[18px]" />
              <span className="relative z-10">{item.label}</span>
            </Link>
          )
        })}
      </nav>

      <div className="px-5 py-4 text-[11px] text-muted">النسخة 0.1 — المرحلة 1</div>
    </aside>
  )
}
