import Link from 'next/link'
import { Clapperboard } from 'lucide-react'

const FOOTER_LINKS = [
  { href: '#features', label: 'المميزات' },
  { href: '#how', label: 'كيف يعمل' },
  { href: '#pricing', label: 'الأسعار' },
  { href: '/login', label: 'تسجيل الدخول' },
] as const

/** Minimal landing footer: brand, anchors, and rights line. */
export function Footer() {
  return (
    <footer className="surface-chrome border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 py-10 sm:px-6 md:flex-row md:justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="gradient-brand flex h-8 w-8 items-center justify-center rounded-lg text-white">
            <Clapperboard className="h-4 w-4" />
          </span>
          <span className="font-extrabold">مصنع الريلز</span>
        </Link>

        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          {FOOTER_LINKS.map((link) =>
            link.href.startsWith('#') ? (
              <a
                key={link.href}
                href={link.href}
                className="text-sm text-muted transition-colors hover:text-fg"
              >
                {link.label}
              </a>
            ) : (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm text-muted transition-colors hover:text-fg"
              >
                {link.label}
              </Link>
            ),
          )}
        </nav>

        <p className="text-center text-xs text-muted">
          © {new Date().getFullYear()} مصنع الريلز — كل الحقوق محفوظة. صُنع في مصر 🇪🇬
        </p>
      </div>
    </footer>
  )
}
