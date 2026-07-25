import {
  BarChart3,
  Calendar,
  Clapperboard,
  Film,
  LayoutDashboard,
  LibraryBig,
  Lightbulb,
  PlugZap,
  Settings,
  Sparkles,
  UserRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

/** Single source of truth for the primary navigation (sidebar + mobile drawer). */
export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

export const NAV: NavItem[] = [
  { href: '/overview', label: 'نظرة عامة', icon: LayoutDashboard },
  { href: '/ideas', label: 'الأفكار', icon: Lightbulb },
  { href: '/studio', label: 'الاستوديو', icon: Film },
  { href: '/pipeline', label: 'خط الإنتاج', icon: Clapperboard },
  { href: '/content', label: 'المحتوى', icon: LibraryBig },
  { href: '/calendar', label: 'التقويم', icon: Calendar },
  { href: '/analytics', label: 'التحليلات', icon: BarChart3 },
  { href: '/tools', label: 'الأدوات والتكاليف', icon: Wrench },
  { href: '/profile', label: 'ملف المحتوى', icon: UserRound },
  { href: '/connections', label: 'الاتصال والحسابات', icon: PlugZap },
  { href: '/settings', label: 'الإعدادات', icon: Settings },
  { href: '/assistant', label: 'المساعد الذكي', icon: Sparkles },
]
