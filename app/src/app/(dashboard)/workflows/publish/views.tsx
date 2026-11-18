'use client';

import Image from 'next/image';
import { useId } from 'react';

import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { PLATFORM_REGISTRY, type SocialPlatformId } from '@/lib/publishing/platforms';
import { Icon } from '@/components/ui/Icon';
import { PlatformSoonBadge } from '@/components/ui/SoonBadge';
import { Switch } from '@/components/ui/Switch';

import type { DraftAccount } from './draft';
import { FieldChips } from './fields';

/**
 * ── What shows under the platforms (ADR-117) ─────────────────────────────────
 *
 * An account's options open with its header: its logo and name, and the one switch that says whether the clip goes
 * there. An account switched off shows only that, so a window never asks for details it will not send. A platform not
 * built yet shows what its window will ask for, locked.
 */

export function AccountHeader({ account, on, onToggle }: { account: DraftAccount; on: boolean; onToggle: (on: boolean) => void }) {
  const t = useT();
  const id = useId();
  const reasonId = useId();
  const brand = PLATFORMS[account.platform];
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full ring-1 ring-ink-150" style={{ background: brand.ground }}>
        <Image src={brand.logo} alt="" width={brand.width} height={brand.height} unoptimized className="size-5 object-contain" />
      </span>
      <span className="min-w-0 flex-1">
        <bdi className="block truncate text-sub font-semibold text-ink-900">{account.name}</bdi>
        <span id={reasonId} className="block text-xs text-ink-600">
          {account.blocked ? t(account.blocked) : brand.name}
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
        onColor={brand.ink}
        aria-describedby={reasonId}
      />
    </div>
  );
}

/** An account switched off: only the way to switch it on is asked. */
export function OffNote() {
  const t = useT();
  return (
    <p className="flex items-center gap-2 rounded-lg border border-dashed border-ink-200 bg-white/60 px-4 py-3 text-body text-ink-700">
      <Icon name="info" size={14} className="shrink-0 text-ink-500" />
      {t('pub.window.offHint')}
    </p>
  );
}

/** A platform not built yet: what its window will ask for, locked, and what only its own app can set. */
export function LockedView({ platform }: { platform: SocialPlatformId }) {
  const t = useT();
  const name = PLATFORM_REGISTRY[platform].name;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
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
