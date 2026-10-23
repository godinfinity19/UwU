import type { Metadata } from 'next';

import { SignupFormShell } from './signup-form-shell';
import { DEFAULT_LANDING, landingPath } from '@/lib/auth/landing';
import { appUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Create Account — UwUMat9' };

/** `?next=` — an invitee without an account signs up here and still lands on the invitation (ISSUES `BUG-10`). */
export default async function SignupPage(props: { searchParams: Promise<{ next?: string }> }) {
  const mainSiteUrl = appUrl() || 'https://uwumat9.com';
  const landing = landingPath((await props.searchParams).next);

  return <SignupFormShell mainSiteUrl={mainSiteUrl} next={landing === DEFAULT_LANDING ? undefined : landing} />;
}

