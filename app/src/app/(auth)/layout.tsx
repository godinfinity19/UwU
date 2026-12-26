import { AuthAsidePanel, AuthFooterBar, AuthHeaderBar } from './_components/AuthBits';
import { PageOutlet } from '@/components/shell/PageOutlet';
import { readLocale } from '@/lib/locale-server';
import { PrefsProvider } from '@/lib/prefs';
import { appUrl } from '@/lib/urls';

/**
 * The auth frame (`(auth)/layout.tsx`), serving `/login`, `/signup`, `/forgot`
 * on `dashboard.uwumat9.com`.
 *
 * Designed with a centered, high-contrast card on the form side and an
 * investor-grade showcase panel on the ink side (`lg:`).
 *
 * The visitor's language is read from the cookie on the server, so a sign-in
 * page opens in Arabic for an Arabic reader instead of switching after the
 * page loads. That makes `/forgot` render per request like its two siblings.
 */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // the site's origin, or '' when this host serves the site too: every link below is then a path on it
  const mainSiteUrl = appUrl();

  return (
    <PrefsProvider initialLocale={await readLocale()}>
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
      <div className="relative flex flex-col justify-between px-4 py-4 sm:px-8 lg:px-12 lg:py-5">
        {/* Subtle ambient background dots */}
        <span aria-hidden className="site-dots pointer-events-none absolute inset-0 opacity-60" />

        {/* Header bar — links to uwumat9.com via standard <a> + EN/AR language toggle */}
        <AuthHeaderBar mainSiteUrl={mainSiteUrl} />

        {/* Centered elevated form card */}
        <main className="relative z-10 flex flex-1 items-center justify-center py-3">
          <div className="sheet w-full max-w-[440px] rounded-card p-6 sm:px-8 sm:py-6">
            <PageOutlet>{children}</PageOutlet>
          </div>
        </main>

        {/* Footer security bar */}
        <AuthFooterBar mainSiteUrl={mainSiteUrl} />
      </div>

      <AuthAsidePanel />
    </div>
    </PrefsProvider>
  );
}

