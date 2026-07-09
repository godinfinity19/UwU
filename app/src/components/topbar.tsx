'use client'

import { LogOut } from 'lucide-react'
import { CurrencyToggle } from '@/components/currency-toggle'
import { signOut } from '@/lib/auth/actions'

export function Topbar({ userName, email }: { userName: string; email: string }) {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-border bg-surface/80 px-4 py-3 backdrop-blur md:px-6">
      <div className="flex items-center gap-3">
        <CurrencyToggle />
      </div>

      <div className="flex items-center gap-3">
        <div className="text-end">
          <p className="text-sm font-semibold leading-tight">{userName}</p>
          {email && <p className="ltr text-[11px] text-muted">{email}</p>}
        </div>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand">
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
