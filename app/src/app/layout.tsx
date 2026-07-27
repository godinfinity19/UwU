import type { Metadata } from 'next'
import './globals.css'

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        {/* Apply the persisted theme + Appearance (glass/background) before
            paint so nothing flashes. Vision UI is a DARK system, so dark is the
            default and `light` is the explicit opt-in — the inverse of the
            previous design. ThemeToggle + AppearancePanel own these values. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var d=document.documentElement;if(localStorage.getItem('rf-theme')==='light')d.setAttribute('data-theme','light');var g=localStorage.getItem('rf-glass');if(g)d.style.setProperty('--glass',g);d.setAttribute('data-bg',localStorage.getItem('rf-bg-mode')||'pillar');var i=localStorage.getItem('rf-bg-image');if(i&&i.indexOf('data:')===0)d.style.setProperty('--app-bg-image','url('+i+')')}catch(e){}",
          }}
        />
        {/* Vision UI's face is "Plus Jakarta Display"; the family that actually
            ships on Google Fonts is Plus Jakarta Sans. It has no Arabic, so IBM
            Plex Sans Arabic carries that. Weights follow Vision UI's own ladder
            (300/400/500/700 — no 600). Loaded via <link> (not next/font) to keep
            builds fast and offline-safe. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;700&family=IBM+Plex+Sans+Arabic:wght@300;400;500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  )
}
