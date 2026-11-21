import type { Metadata } from 'next';

import { SignupFormShell } from './signup-form-shell';
import { DEFAULT_LANDING, landingPath } from '@/lib/auth/landing';
import { googleSignInState } from '@/lib/auth/providers';
import { isSupabaseConfigured } from '@/lib/env';
import { appUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Create Account — UwUMat9' };

/**
 * `?next=` — an invitee without an account signs up here and still lands on the invitation (ISSUES `BUG-10`).
 * The Google button shows only while Supabase Auth takes Google (`lib/auth/providers`, ISSUES BUG-34).
 */
export default async function SignupPage(props: { searchParams: Promise<{ next?: string }> }) {
  const mainSiteUrl = appUrl();
  const landing = landingPath((await props.searchParams).next);
  const google = isSupabaseConfigured() && (await googleSignInState()) !== 'off';

  return <SignupFormShell mainSiteUrl={mainSiteUrl} google={google} next={landing === DEFAULT_LANDING ? undefined : landing} />;
}

