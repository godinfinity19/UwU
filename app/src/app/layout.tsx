import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Reels Factory — مركز أتمتة المحتوى',
  description:
    'مركز تحكّم لتحويل الفيديوهات الطويلة إلى ريلز/شورتس ونشرها آليًا عبر المنصات.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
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
