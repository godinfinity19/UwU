import type { Metadata } from 'next';

import { SignupFormShell } from './signup-form-shell';
import { appUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Create Account — UwUMat9' };

export default function SignupPage() {
  const mainSiteUrl = appUrl() || 'https://uwumat9.com';

  return <SignupFormShell mainSiteUrl={mainSiteUrl} />;
}

