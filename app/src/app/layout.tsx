import type { Metadata, Viewport } from 'next'
import { IBM_Plex_Sans_Arabic } from 'next/font/google'
import { DEFAULT_LOCALE } from '@/lib/i18n'
import { PrefsProvider } from '@/lib/prefs'
import './globals.css'

/**
 * ONE face for the entire product: IBM Plex Sans Arabic, both scripts.
 *
 * `latin` is in the subset list and is not optional. Loaded with `['arabic']`
 * alone, next/font emits a `unicode-range` covering Arabic only — so every Latin
 * letter and every digit falls straight past this font to whatever the OS
 * offers, and the product ends up in two typefaces while appearing to declare
 * one. The family does carry a full Latin set; it just has to be asked for.
 *
 * 600 is the reason this moved off the old <link>: that link loaded
 * 300/400/500/700, so `font-semibold` had to be remapped to 500 in the Tailwind
 * config. With a real 600 the remap is gone and headings get the weight they ask
 * for. 700 is loaded because every KPI number is `font-bold`.
 *
 * next/font self-hosts under /_next/static/media/, which the live CSP already
 * permits via `font-src 'self'` — so this needs no CSP edit, and the request to
 * fonts.googleapis.com disappears.
 */
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  display: 'swap',
  variable: '--font-ar',
  weight: ['400', '500', '600', '700'],
})

export const metadata: Metadata = {
  title: 'Reels Factory — مركز أتمتة المحتوى',
  description:
    'مركز تحكّم لتحويل الفيديوهات الطويلة إلى ريلز/شورتس ونشرها آليًا عبر المنصات بجودة 1080 وصوت نقي.',
  applicationName: 'Reels Factory',
  keywords: ['ريلز', 'شورتس', 'أتمتة المحتوى', 'يوتيوب', 'إنستجرام', 'فيسبوك', 'Reels', 'Shorts'],
  openGraph: {
    title: 'مصنع الريلز — Reels Factory',
    description: 'حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر — تلقائيًا.',
    type: 'website',
    locale: 'ar_EG',
    siteName: 'Reels Factory',
  },
}

export const viewport: Viewport = {
  themeColor: '#FBFAF7',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /**
     * Direction is hard-coded, not read from a cookie. The incoming system ships
     * a locale cookie and an `ar`/`en` switch; this product is Arabic-only and
     * has no language control anywhere in the UI, so resolving a locale per
     * request would only add a cookie read that can never return anything else.
     * `PrefsProvider` is initialised with the same fixed locale.
     */
    <html lang="ar" dir="rtl" className={arabic.variable} suppressHydrationWarning>
      <head>
        {/* Apply the persisted theme + Appearance (glass/background) before paint
            so nothing flashes. KEPT THROUGH THE TRANSPLANT (install brief D5):
            the four keys below are a contract with AppearanceProvider, and the
            new design system is light-only, so the light/dark control is hidden
            rather than removed — dropping these would desync stored prefs. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var d=document.documentElement;if(localStorage.getItem('rf-theme')==='light')d.setAttribute('data-theme','light');var g=localStorage.getItem('rf-glass');if(g)d.style.setProperty('--glass',g);d.setAttribute('data-bg',localStorage.getItem('rf-bg-mode')||'pillar');var i=localStorage.getItem('rf-bg-image');if(i&&i.indexOf('data:')===0)d.style.setProperty('--app-bg-image','url('+i+')')}catch(e){}",
          }}
        />
      </head>
      <body className="min-h-screen font-sans antialiased">
        {/*
          The last net under the scroll entrances. Scroll-revealed blocks are
          server-rendered at `opacity: 0`, so if React never mounts — a hydration
          error, a bundle that 404s, a browser that refuses IntersectionObserver
          — the page stays blank and reports nothing.

          This runs before the body is parsed and depends on nothing. If the
          mount happens, `useReveal` clears the timer and the entrances play as
          designed; if it doesn't, `rv-off` lands and every block is readable.
          Inline rather than a module because a net that shares a failure mode
          with the thing it is catching is not a net.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.__rv=setTimeout(function(){document.documentElement.classList.add('rv-off')},2500)",
          }}
        />
        <PrefsProvider initialLocale={DEFAULT_LOCALE}>{children}</PrefsProvider>
      </body>
    </html>
  )
}
