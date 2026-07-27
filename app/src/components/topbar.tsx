'use client'

import { LogOut } from 'lucide-react'
import { ActivityCentre } from '@/components/activity/activity-centre'
import { CurrencyToggle } from '@/components/currency-toggle'
import { MobileNav } from '@/components/mobile-nav'
import { WorldClock } from '@/components/world-clock'
import { signOut } from '@/lib/auth/actions'

export function Topbar({ userName, email }: { userName: string; email: string }) {
  return (
    // Vision UI navbar (ADR-035): the near-invisible white sheen gradient over a
    // heavy blur, so the canvas reads through it — the blur and a single hairline
    // are what separate it from whatever scrolls beneath.
    <header className="surface-chrome sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border/40 px-3 py-3 sm:gap-3 sm:px-6">
      <div className="flex items-center gap-2 sm:gap-3">
        <MobileNav userName={userName} email={email} />
        <ActivityCentre />
        <div className="hidden sm:block">
          <WorldClock />
        </div>
        <div className="hidden md:block">
          <CurrencyToggle />
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden text-end sm:block">
          <p className="text-sm font-semibold leading-tight text-fg">{userName}</p>
          {/* `.ltr` on the block would flip its alignment away from the name
              above it — isolate only the address. */}
          {email && (
            <p className="text-xs text-muted">
              <span className="ltr">{email}</span>
            </p>
          )}
        </div>
        <span className="bg-gradient-info flex h-11 w-11 items-center justify-center rounded-md text-sm font-semibold text-white shadow-glow">
          {userName.slice(0, 1).toUpperCase()}
        </span>
        <form action={signOut}>
          <button
            type="submit"
            title="تسجيل الخروج"
            className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-card2 hover:text-danger"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </form>
      </div>
    </header>
  )
}
