'use client';

import Link from 'next/link';
import { useState } from 'react';

import { useT } from '@/lib/prefs';

/**
 * What a person can do with their sign-in. It needs nothing from their profile, so it stands
 * whether the profile was read or not.
 */
export function SignOutButton() {
  const t = useT();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const res = await fetch('/api/auth/signout', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as { redirectTo?: string } | null;
      window.location.replace(data?.redirectTo || '/login');
    } catch {
      window.location.href = '/api/auth/signout';
    }
  };

  return (
    <button
      type="button"
      disabled={signingOut}
      onClick={handleSignOut}
      className="h-[34px] rounded-full border border-critical-line bg-critical-wash/70 px-4 text-xs font-semibold text-critical-ink transition-colors duration-150 ease-brand hover:bg-critical-wash active:scale-[0.97] disabled:opacity-50"
    >
      {signingOut ? t('acct.signingOut') : t('acct.signOut')}
    </button>
  );
}

export function PasswordLink() {
  const t = useT();
  return (
    <Link
      href="/account/password"
      className="text-body font-medium text-brand-600 underline decoration-brand-600/30 underline-offset-[3px] hover:text-brand-700"
    >
      {t('acct.password.change')}
    </Link>
  );
}
