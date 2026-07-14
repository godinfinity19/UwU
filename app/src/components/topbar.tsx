'use client'

import { LogOut } from 'lucide-react'
import { CurrencyToggle } from '@/components/currency-toggle'
import { MobileNav } from '@/components/mobile-nav'
import { ProgressButton } from '@/components/progress-button'
import { WorldClock } from '@/components/world-clock'
import { signOut } from '@/lib/auth/actions'

export function Topbar({ userName, email }: { userName: string; email: string }) {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface/80 px-3 py-3 backdrop-blur sm:gap-3 sm:px-6">
      <div className="flex items-center gap-2 sm:gap-3">
        <MobileNav userName={userName} email={email} />
        <ProgressButton />
        <div className="hidden sm:block">
          <WorldClock />
        </div>
        <div className="hidden md:block">
          <CurrencyToggle />
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden text-end sm:block">
          <p className="text-sm font-semibold leading-tight">{userName}</p>
          {email && <p className="ltr text-[11px] text-muted">{email}</p>}
        </div>
        <span className="gradient-brand flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white shadow-glow">
          {userName.slice(0, 1).toUpperCase()}
        </span>
        <form action={signOut}>
          <button
            type="submit"
            title="تسجيل الخروج"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-danger/10 hover:text-danger"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </form>
      </div>
    </header>
  )
}
