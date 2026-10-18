import type { Metadata } from 'next';

import { ForgotPasswordForm } from './forgot-form';

export const metadata: Metadata = { title: 'Reset Password — UwUMat9' };

export default function ForgotPage() {
  return <ForgotPasswordForm />;
}

