'use client';

import type { ReactNode } from 'react';

import { SiteFooter } from '@/app/_site/SiteFooter';
import { SiteNav } from '@/app/_site/SiteNav';
import { usePrefs } from '@/lib/prefs';
import type { UwuState } from '@/components/uwu/Uwu';

export function SitePageShell({
  children,
}: {
  children: ReactNode;
  mascotState?: UwuState;
  mascotLabel?: string;
  mascotLabelEn?: string;
}) {
  const { dir } = usePrefs();

  return (
    <div dir={dir} className="min-h-dvh bg-paper text-ink-900">
      <SiteNav />
      <main className="mx-auto w-full max-w-prose px-5 py-10">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export function BilingualProse({ en, ar }: { en: string; ar: string }) {
  const { locale } = usePrefs();
  return <div className="legal-prose" dangerouslySetInnerHTML={{ __html: locale === 'ar' ? ar : en }} />;
}
