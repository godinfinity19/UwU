import type { Metadata, Viewport } from 'next'
import { Rubik } from 'next/font/google'
import { headers } from 'next/headers'
import Script from 'next/script'
import { SITE_META } from '@/app/_site/content'
import { OPEN_GRAPH_BASE, SITE_NAME, TWITTER_BASE } from '@/app/_site/metadata'
import { MascotProvider } from '@/components/uwu/useMascot'
import { errorReportingSettings } from '@/lib/env'
import { DEFAULT_LOCALE } from '@/lib/i18n'
import { NONCE_HEADER } from '@/lib/net/csp'
import { ERROR_REPORTING_META, readDsn } from '@/lib/observability/error-reporting'
import { PrefsProvider } from '@/lib/prefs'
import { SITE_ORIGIN } from '@/lib/seo/crawlers'
import './globals.css'

/**
 * ONE face for the entire product: Rubik, both scripts (ADR-147, the owner's
 * choice on 2026-12-04 of a soft face for English and Arabic alike; IBM Plex
 * Sans Arabic before it). Its rounded corners are the softness; its Arabic and
 * its Latin were drawn as one family, so a line that mixes them keeps one
 * colour and one height.
 *
 * `latin` is in the subset list and is not optional. Loaded with `['arabic']`
 * alone, next/font emits a `unicode-range` covering Arabic only — so every Latin
 * letter and every digit falls straight past this font to whatever the OS
 * offers, and the product ends up in two typefaces while appearing to declare
 * one. The family does carry a full Latin set; it just has to be asked for.
 *
 * 400/500/600/700 are the weights the type ladder uses: `font-semibold` is a
 * real 600 for headings, and 700 because every KPI number is `font-bold`.
 * The variable keeps its old name, `--font-ar`, which the Tailwind families
 * and `globals.css` read.
 *
 * next/font self-hosts under /_next/static/media/, which the live CSP already
 * permits via `font-src 'self'` — so this needs no CSP edit, and the request to
 * fonts.googleapis.com disappears.
 */
const arabic = Rubik({
  subsets: ['arabic', 'latin'],
  display: 'swap',
  variable: '--font-ar',
  weight: ['400', '500', '600', '700'],
})

/**
 * The defaults every page starts from. Each public page replaces the title,
 * description, Open Graph and canonical with its own (`sitePageMetadata`,
 * `app/_site/metadata.ts`); the canonical is deliberately absent here, or the
 * 404 and the dashboard would inherit the landing's.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: { default: SITE_META.title, template: '%s' },
  description: SITE_META.description,
  applicationName: SITE_NAME,
  keywords: ['UwUMat9', 'Eco Controller', 'automation control plane', 'n8n', 'Make', 'Make.com', 'workflow automation', 'managed automation server', 'no-code automation', 'Arabic automation'],
  openGraph: { ...OPEN_GRAPH_BASE, title: SITE_META.title, description: SITE_META.ogDescription },
  twitter: { ...TWITTER_BASE, title: SITE_META.title, description: SITE_META.ogDescription },
}

export const viewport: Viewport = {
  themeColor: '#F7F8FC',
  width: 'device-width',
  initialScale: 1,
}

/**
 * The three scripts written here carry this request's nonce (`middleware.ts`,
 * `lib/net/csp.ts`): the policy runs no inline script without it. Next stamps
 * its own. Reading the header renders every page per request, which on the
 * Worker they already were (ISSUES §3). The browser hides a nonce from the DOM
 * once a script has run, so React would report every one as a mismatch —
 * hence `suppressHydrationWarning` on the two inline scripts.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined
  const reporting = errorReportingSettings()
  const errorDsn = readDsn(reporting.dsn)

  return (
    <html lang="en" dir="ltr" className={arabic.variable} suppressHydrationWarning>
      <head>
        {/* The browser's error reporting (ADR-130): `instrumentation-client.ts` reads this tag; without it the page loads none of the SDK. */}
        {errorDsn ? (
          <meta name={ERROR_REPORTING_META} content={errorDsn} data-environment={reporting.environment ?? ''} data-release={reporting.release ?? ''} />
        ) : null}
        {/*
          The persisted language, before the first paint, so an Arabic visitor
          never sees a left-to-right frame, and the dashboard's rail folded if
          this browser folded it (`lib/rail.ts`, its key `uwu-rail`), so it never
          opens and folds again. The theme / glass / wallpaper keys this script
          used to apply have had no reader since ADR-036 and were retired with
          ADR-063. Storage last: a browser that refuses it still gets its language.
        */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html:
              "try{var d=document.documentElement;var m=document.cookie.match(/(?:^|;\\s*)rf_locale_v2=(ar|en)/);var l=m?m[1]:'en';d.lang=l;d.dir=l==='ar'?'rtl':'ltr';if(localStorage.getItem('uwu-rail')==='folded')d.dataset.rail='folded'}catch(e){}",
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
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html:
              "window.__rv=setTimeout(function(){document.documentElement.classList.add('rv-off')},2500)",
          }}
        />
        <PrefsProvider initialLocale={DEFAULT_LOCALE}>
          <MascotProvider>{children}</MascotProvider>
        </PrefsProvider>
        <Script src="/uwu/uwu-status.js" strategy="lazyOnload" nonce={nonce} />
      </body>
    </html>
  )
}
