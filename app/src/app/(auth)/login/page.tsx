import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { AuthMascotBadge } from '../_components/AuthBits';
import { LoginCard } from './login-card';
import { DEFAULT_LANDING, landingPath } from '@/lib/auth/landing';
import { googleSignInState } from '@/lib/auth/providers';
import { signInErrorSaying } from '@/lib/auth/sign-in-errors';
import { isSupabaseConfigured } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { dashboardUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Sign In — UwUMat9' };

export const dynamic = 'force-dynamic';

/**
 * Sign-in page on `dashboard.uwumat9.com/login`.
 *
 * `?next=` is where the sign-in started — an invitation, the change-password
 * page — and every way of signing in carries it back there (`landingPath`
 * decides whether it is one of ours; ISSUES `BUG-10`).
 *
 * ⚠️ No `<Suspense>` wrapper around `LoginCard` (per CL-12 in ISSUES.md) so the
 * entire form renders in the initial SSR payload without streaming deadlocks.
 *
 * `?error=` is why a sign-in came back here (`lib/auth/sign-in-errors`), said
 * in the reader's words; the Google button shows only while Supabase Auth takes
 * Google (`lib/auth/providers`, ISSUES BUG-34).
 */
export default async function LoginPage(props: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const configured = isSupabaseConfigured();
  const params = await props.searchParams;
  const landing = landingPath(params.next);
  const notice = signInErrorSaying(params.error);
  // the visitor reads only that signing in is unavailable; what is missing is the operator's to read
  if (!configured) console.error('[auth] sign-in is off: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY were not set when the app was built.');

  if (configured) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect(`${dashboardUrl()}${landing}`);
  }

  const google = configured && (await googleSignInState()) !== 'off';

  return (
    <div>
      <AuthMascotBadge />
      <LoginCard supabaseConfigured={configured} google={google} notice={notice} next={landing === DEFAULT_LANDING ? undefined : landing} />
    </div>
  );
}

