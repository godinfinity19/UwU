import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { AuthMascotBadge } from '../_components/AuthBits';
import { LoginCard } from './login-card';
import { isSupabaseConfigured } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { dashboardUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Sign In — UwUMat9' };

export const dynamic = 'force-dynamic';

/**
 * Sign-in page on `dashboard.uwumat9.com/login`.
 *
 * ⚠️ No `<Suspense>` wrapper around `LoginCard` (per CL-12 in ISSUES.md) so the
 * entire form renders in the initial SSR payload without streaming deadlocks.
 */
export default async function LoginPage() {
  const configured = isSupabaseConfigured();

  if (configured) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect(`${dashboardUrl()}/overview`);
  }

  return (
    <div>
      <AuthMascotBadge />
      <LoginCard supabaseConfigured={configured} />
    </div>
  );
}

