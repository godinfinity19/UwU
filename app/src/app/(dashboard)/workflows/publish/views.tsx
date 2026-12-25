'use client';

import { useT } from '@/lib/prefs';
import { PLATFORM_REGISTRY, type SocialPlatformId } from '@/lib/publishing/platforms';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformInkOf, platformNameOf } from '@/components/ui/PlatformLogo';
import { PlatformSoonBadge } from '@/components/ui/SoonBadge';
import { Switch } from '@/components/ui/Switch';

import type { DraftAccount } from '@/lib/publishing/draft';
import { FieldChips } from './fields';

/**
 * ── What shows under the window's row of accounts (ADR-117) ──────────────────
 *
 * An account's options open with its header, a block of its own: its logo and name, and the one switch that says
 * whether the clip goes there. An account switched off shows only that, so a window never asks for details it will
 * not send. A platform not built yet shows what its window will ask for, locked.
 */

export function AccountHeader({ account, on, onToggle }: { account: DraftAccount; on: boolean; onToggle: (on: boolean) => void }) {
  const t = useT();
  const id = useSteadyId();
  const reasonId = useSteadyId();
  return (
    <div className="sheet-tile flex items-center gap-3 p-3">
      <PlatformLogo id={account.platform} box="size-10 shrink-0 rounded-full ring-1 ring-ink-150" />
      <span className="min-w-0 flex-1">
        <span dir="auto" className="align-page block truncate text-sub font-semibold text-ink-900">
          {account.name}
        </span>
        <span id={reasonId} className={account.blocked ? 'block text-xs font-medium text-warning-ink' : 'block text-xs text-ink-600'}>
          {account.blocked ? t(account.blocked) : platformNameOf(account.platform)}
        </span>
      </span>
      <label htmlFor={id} className="text-sm font-medium text-ink-700">
        {t('pub.window.publishHere')}
      </label>
      <Switch
        id={id}
        checked={on && !account.blocked}
        disabled={account.blocked !== null}
        onCheckedChange={onToggle}
        onColor={platformInkOf(account.platform)}
        aria-describedby={reasonId}
      />
    </div>
  );
}

/** An account switched off: only the way to switch it on is asked, in a clip's words unless the window has its own. */
export function OffNote({ hint }: { hint?: string }) {
  const t = useT();
  return (
    <p className="sheet-note flex items-center gap-2 px-3.5 py-3 text-body text-ink-700">
      <Icon name="info" size={14} className="shrink-0 text-ink-500" />
      {hint ?? t('pub.window.offHint')}
    </p>
  );
}

/** A platform not built yet: what its window will ask for, locked, and what only its own app can set. */
export function LockedView({ platform }: { platform: SocialPlatformId }) {
  const t = useT();
  const name = PLATFORM_REGISTRY[platform].name;
  return (
    <div className="flex flex-col gap-4">
      <div className="sheet-tile flex items-center gap-3 p-3">
        <PlatformLogo id={platform} box="size-10 shrink-0 rounded-full text-sub ring-1 ring-ink-150" quiet />
        <span className="min-w-0 flex-1 text-sub font-semibold text-ink-900">{name}</span>
        <PlatformSoonBadge id={platform} />
      </div>
      <p className="text-body text-ink-700">{t('pub.window.locked', { platform: name })}</p>
      <FieldChips platform={platform} state="soon" />
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold text-ink-700">{t('pub.window.unavailable', { platform: name })}</p>
        <FieldChips platform={platform} state="not-in-api" />
      </div>
    </div>
  );
}
