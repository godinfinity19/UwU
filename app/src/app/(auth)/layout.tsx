import { AuthAsidePanel, AuthFooterBar, AuthHeaderBar } from './_components/AuthBits';
import { appUrl } from '@/lib/urls';

/**
 * The auth frame (`(auth)/layout.tsx`), serving `/login`, `/signup`, `/forgot`
 * on `dashboard.uwumat9.com`.
 *
 * Designed with a centered, high-contrast card on the form side and an
 * investor-grade Automation Broker showcase panel on the ink side (`lg:`).
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const mainSiteUrl = appUrl() || 'https://uwumat9.com';

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
      <div className="relative flex flex-col justify-between px-4 py-4 sm:px-8 lg:px-12 lg:py-5">
        {/* Subtle ambient background dots */}
        <span aria-hidden className="site-dots pointer-events-none absolute inset-0 opacity-60" />

        {/* Header bar — links to uwumat9.com via standard <a> + EN/AR language toggle */}
        <AuthHeaderBar mainSiteUrl={mainSiteUrl} />

        {/* Centered elevated form card */}
        <main className="relative z-10 flex flex-1 items-center justify-center py-3">
          <div className="w-full max-w-[440px] rounded-card border border-ink-200/90 bg-white p-6 shadow-lift sm:px-8 sm:py-6">
            {children}
          </div>
        </main>

        {/* Footer security bar */}
        <AuthFooterBar mainSiteUrl={mainSiteUrl} />
      </div>

      <AuthAsidePanel />
    </div>
  );
}

