import Link from 'next/link'
import { Clapperboard } from 'lucide-react'

const FOOTER_LINKS = [
  { href: '#features', label: 'المميزات' },
  { href: '#how', label: 'كيف يعمل' },
  { href: '#pricing', label: 'الأسعار' },
  { href: '/login', label: 'تسجيل الدخول' },
] as const

const FOOTER_LINK_CLASS = 'text-base text-muted-strong transition-colors hover:text-brand'

/**
 * Landing footer — the closing parchment tile (spec: footer = parchment canvas,
 * 64px padding, relaxed-leading link column, fine-print legal line). No top
 * border: the tile above it is white, so the colour change is already the rule.
 */
export function Footer() {
  return (
    <footer className="tile-parchment px-4 py-16 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-8 md:flex-row md:items-start md:justify-between">
        <Link href="/" className="flex items-center gap-2 text-fg">
          <Clapperboard className="h-4 w-4" />
          <span className="font-semibold">مصنع الريلز</span>
        </Link>

        <nav className="flex flex-wrap items-center justify-center gap-x-8 leading-loose md:flex-col md:items-start md:gap-x-0">
          {FOOTER_LINKS.map((link) =>
            link.href.startsWith('#') ? (
              <a key={link.href} href={link.href} className={FOOTER_LINK_CLASS}>
                {link.label}
              </a>
            ) : (
              <Link key={link.href} href={link.href} className={FOOTER_LINK_CLASS}>
                {link.label}
              </Link>
            ),
          )}
        </nav>

        <p className="text-center text-xs text-muted md:text-end">
          © {new Date().getFullYear()} مصنع الريلز — كل الحقوق محفوظة. صُنع في مصر 🇪🇬
        </p>
      </div>
    </footer>
  )
}
