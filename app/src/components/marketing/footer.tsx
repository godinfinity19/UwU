import Link from 'next/link'
import { Clapperboard } from 'lucide-react'

const FOOTER_LINKS = [
  { href: '#features', label: 'المميزات' },
  { href: '#how', label: 'كيف يعمل' },
  { href: '#pricing', label: 'الأسعار' },
  { href: '/login', label: 'تسجيل الدخول' },
] as const

// Cyan-end link tone: `--brand-on-dark` is the accent that stays AA-legible on
// the navy canvas (and resolves back to info blue in the light theme).
const FOOTER_LINK_CLASS = 'text-base text-muted transition-colors hover:text-brand-dark'

/**
 * Landing footer — the closing «Vision UI» band. It rests on the same navy cover
 * gradient as the page, so a single hairline (not a colour change) separates it
 * from the section above; the wordmark keeps the info-gradient mark used in the
 * nav and on the sign-in card.
 */
export function Footer() {
  return (
    <footer className="border-t border-border/40 px-4 py-16 sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-8 md:flex-row md:items-start md:justify-between">
        <Link href="/" className="flex items-center gap-2 text-fg">
          <span className="bg-gradient-info flex h-8 w-8 items-center justify-center rounded-md text-white">
            <Clapperboard className="h-4 w-4" />
          </span>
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
