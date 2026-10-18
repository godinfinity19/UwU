'use client';

import { useState, useTransition } from 'react';

import { saveAccount } from '@/app/(dashboard)/account/actions';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';

/**
 * The person.
 *
 * ## Why the image is a URL field and not an upload
 *
 * There is no upload path in this product: no `<input type="file">` anywhere in
 * `app/src`, no Supabase Storage policy on `storage.objects`, and the only
 * bucket that exists (`clips`) is private and keyed by job id. Shipping a file
 * picker would mean shipping a control that cannot store anything.
 *
 * A URL field is the honest version of the same feature — it works today, it
 * costs nothing, and it does not pretend. When avatar storage is built this
 * becomes an upload and the column does not change.
 */
export function AccountForm({
  fullName,
  handle,
  avatarUrl,
  email,
}: {
  fullName: string;
  handle: string;
  avatarUrl: string;
  email: string;
}) {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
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
    <Card>
      <form
        className="flex flex-col gap-4"
        action={(fd) =>
          start(async () => {
            setResult(await saveAccount(fd));
          })
        }
      >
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
              <h2 className="text-sub font-semibold">Your Profile</h2>
              <p className="ltr-num truncate font-mono text-mono-lg text-ink-500">{email}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="h-[34px] rounded-in border border-critical-line bg-critical-wash px-3 text-xs font-semibold text-critical-ink transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            {signingOut ? 'Signing out…' : 'Sign Out'}
          </button>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Full Name</span>
            <input
              name="fullName"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-[38px] rounded-in border border-ink-200 bg-white px-3 text-body outline-none focus:border-brand-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="eyebrow">Personal Handle</span>
            <input
              name="handle"
              dir="ltr"
              defaultValue={handle}
              placeholder="mohamed"
              pattern="[a-z0-9][a-z0-9_]{1,28}[a-z0-9]"
              className="ltr-num h-[38px] rounded-in border border-ink-200 bg-white px-3 font-mono text-mono-lg outline-none focus:border-brand-500"
            />
            <span className="text-xs text-ink-500">Globally unique across the platform; can be left blank.</span>
          </label>

          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="eyebrow">Avatar URL</span>
            <input
              name="avatarUrl"
              type="url"
              dir="ltr"
              defaultValue={avatarUrl}
              placeholder="https://…"
              className="ltr-num h-[38px] rounded-in border border-ink-200 bg-white px-3 font-mono text-mono-lg outline-none focus:border-brand-500"
            />
            <span className="text-xs text-ink-500">
              Direct file uploads are not yet enabled — provide a public image URL.
            </span>
          </label>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="h-[38px] rounded-in bg-ink-900 px-5 text-body font-medium text-white transition-opacity duration-150 disabled:opacity-60"
          >
            {pending ? 'Saving…' : 'Save'}
          </button>

          {/* what the server said — never a pre-written success string */}
          {result ? (
            <p
              className={
                result.ok
                  ? 'text-body text-success-ink'
                  : 'text-body text-critical-ink'
              }
            >
              {result.message}
            </p>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
