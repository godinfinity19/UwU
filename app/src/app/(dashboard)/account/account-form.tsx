'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';

import { saveAccount } from '@/app/(dashboard)/account/actions';
import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { inputClass } from '@/components/ui/Modal';

/**
 * The person.
 *
 * ## Why the image is a URL field and not an upload
 *
 * There is nowhere to keep a picture in this product: no Supabase Storage
 * policy on `storage.objects`, and the only bucket that exists (`clips`) is
 * private and keyed by job id. Shipping a file picker would mean shipping a
 * control that cannot store anything.
 *
 * A URL field is the honest version of the same feature — it works today, it
 * costs nothing, and it does not pretend. When avatar storage is built this
 * becomes an upload and the column does not change.
 *
 * ## Why the user id is shown
 *
 * Support asks for it, and the operator of an installation lists it in
 * `PLATFORM_ADMIN_USER_IDS` (ADR-067). It is an identifier, not a secret: on
 * its own it opens nothing.
 */
export function AccountForm({
  fullName,
  handle,
  avatarUrl,
  email,
  userId,
}: {
  fullName: string;
  handle: string;
  avatarUrl: string;
  email: string;
  userId: string;
}) {
  const t = useT();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const [name, setName] = useState(fullName);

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
    <RevealBlock>
      <Card>
        <form ref={keepTyped} data-done={result?.ok} className="flex flex-col gap-4" action={(fd) => start(async () => setResult(await saveAccount(fd)))}>
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {avatarUrl ? (
                // reason: an arbitrary remote URL — next/image needs every host allow-listed.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="h-[42px] w-[42px] rounded-full object-cover" />
              ) : (
                <Avatar name={name || email} size={42} />
              )}
              <div className="min-w-0">
                <h2 className="text-sub font-semibold text-ink-900">{t('acct.profile')}</h2>
                <p className="ltr-num truncate font-mono text-mono-lg text-ink-600">{email}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              className="h-[34px] rounded-full border border-critical-line bg-critical-wash/70 px-4 text-xs font-semibold text-critical-ink transition-colors duration-150 ease-brand hover:bg-critical-wash active:scale-[0.97] disabled:opacity-50"
            >
              {signingOut ? t('acct.signingOut') : t('acct.signOut')}
            </button>
          </header>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('acct.name')}</span>
              <input
                name="fullName"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('acct.handle')}</span>
              <input
                name="handle"
                dir="ltr"
                defaultValue={handle}
                placeholder="mohamed"
                pattern="[a-z0-9][a-z0-9_]{1,28}[a-z0-9]"
                className={cn(inputClass, 'ltr-num font-mono')}
              />
              <span className="text-xs leading-relaxed text-ink-600">{t('acct.handle.hint')}</span>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="eyebrow">{t('acct.avatar')}</span>
              <input
                name="avatarUrl"
                type="url"
                dir="ltr"
                defaultValue={avatarUrl}
                placeholder="https://…"
                className={cn(inputClass, 'ltr-num font-mono')}
              />
              <span className="text-xs leading-relaxed text-ink-600">{t('acct.avatar.hint')}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="h-[38px] brand-fill rounded-full px-5 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97] disabled:opacity-60"
            >
              {pending ? t('action.saving') : t('action.save')}
            </button>

            {/* what the server said — never a pre-written success string */}
            {result ? (
              <p role="status" className={result.ok ? 'text-body text-success-ink' : 'text-body text-critical-ink'}>
                {t(result.key, result.params)}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-150 pt-3">
            <span className="eyebrow">{t('acct.password')}</span>
            <Link
              href="/account/password"
              className="text-body font-medium text-brand-600 underline decoration-brand-600/30 underline-offset-[3px] hover:text-brand-700"
            >
              {t('acct.password.change')}
            </Link>
          </div>

          <div className="flex flex-col gap-1 border-t border-ink-150 pt-3">
            <span className="eyebrow">{t('acct.userId')}</span>
            <code dir="ltr" className="self-start break-all rounded-sm bg-ink-50 px-2 py-1 font-mono text-mono-sm text-ink-700 select-all">
              {userId}
            </code>
            <span className="text-xs leading-relaxed text-ink-600">{t('acct.userId.hint')}</span>
          </div>
        </form>
      </Card>
    </RevealBlock>
  );
}
