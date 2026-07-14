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
    <html lang="ar" dir="rtl">
      <head>
        {/* Apply the persisted theme before paint so light-mode users never
            flash dark (ThemeToggle owns the value; default is dark). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('rf-theme')==='light')document.documentElement.setAttribute('data-theme','light')}catch(e){}",
          }}
        />
        {/* Cairo via <link> (not next/font) to keep builds fast and offline-safe;
            degrades to the system font stack in globals.css if Google is blocked. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen">{children}</body>
    </html>
  )
}
