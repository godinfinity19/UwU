'use client';

import Link from 'next/link';
import { useId, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { shownAccountName } from '@/lib/publishing/platforms';
import { DOOR_ORDER, DOOR_REGISTRY, doorState, type DoorId } from '@/lib/templates/content-repost/doors';
import { Icon } from '@/components/ui/Icon';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import type { SetupDraft } from './setup-model';
import { CHOSEN, type AccountsState, type Change } from './setup-parts';

/**
 * ── The source step's parts for a video taken from its owner's file (ADR-173) ─
 *
 * The channel the video is on, which YouTube is asked about before a run starts, and the door its file comes in
 * by. Only connected YouTube channels can be chosen: one that needs a new sign-in could not be asked. The doors
 * are the registry's (`content-repost/doors.ts`): the built one is marked chosen, each other one says "Soon".
 */

/** The organization's connected YouTube channels to choose from, or the way to connect one. */
export function ChannelPicker({
  draft,
  onChange,
  accounts,
  field,
}: {
  draft: SetupDraft;
  onChange: Change;
  accounts: AccountsState;
  field: RefObject<HTMLInputElement | null>;
}) {
  const t = useT();
  const hintId = useId();
  const name = useId();

  if (accounts.state !== 'read') {
    return (
      <p role="status" className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name={accounts.state === 'reading' ? 'spinner' : 'info'} size={12} className="mt-[2px] shrink-0" />
        {t(accounts.state === 'reading' ? 'runsetup.pub.reading' : 'runsetup.channel.unread')}
      </p>
    );
  }
  const channels = accounts.accounts.filter((account) => account.platform === 'youtube' && account.status === 'connected');

  return (
    <fieldset aria-describedby={hintId} className="flex flex-col gap-2">
      <legend className="eyebrow">{t('runsetup.channel.label')}</legend>
      {channels.length === 0 ? (
        <p className="text-body text-ink-700">
          {t('runsetup.channel.none')}
          {' · '}
          <Link href="/publishing" className="font-medium text-brand-700 hover:underline">
            {t('runsetup.pub.connect')}
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {channels.map((account, index) => (
            <li key={account.id}>
              <label className="flex items-start gap-2.5 text-body text-ink-900">
                <input
                  ref={index === 0 ? field : undefined}
                  type="radio"
                  name={name}
                  className="mt-1 size-4 shrink-0 accent-brand-600"
                  checked={draft.channel === account.id}
                  onChange={() => onChange({ channel: account.id })}
                />
                <bdi className="min-w-0 break-words">{shownAccountName(account)}</bdi>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p id={hintId} className="text-xs text-ink-600">
        {t('runsetup.channel.hint')}
      </p>
    </fieldset>
  );
}

/** The doors a video's own file can come in by. */
export function DoorPicker() {
  const t = useT();
  const pickId = useId();
  return (
    <section aria-labelledby={pickId}>
      <h4 id={pickId} className="eyebrow mb-2">
        {t('runsetup.door.pick')}
      </h4>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {DOOR_ORDER.map((id) => (
          <DoorTile key={id} id={id} />
        ))}
      </ul>
    </section>
  );
}

function DoorTile({ id }: { id: DoorId }) {
  const t = useT();
  const nameId = useId();
  const entry = DOOR_REGISTRY[id];
  const built = doorState(id) === 'built';
  return (
    <li>
      <div
        role="group"
        aria-labelledby={nameId}
        aria-disabled={built ? undefined : 'true'}
        className={cn('glass-tile flex h-full flex-col gap-1 rounded-in px-3 py-2.5', built && CHOSEN)}
      >
        <div className="flex items-start justify-between gap-2">
          <span id={nameId} className={cn('flex min-w-0 items-center gap-2 text-body', built ? 'font-semibold text-ink-900' : 'text-ink-600')}>
            {built ? <Icon name="check" size={14} strokeWidth={2.25} className="shrink-0 text-success-ink" /> : null}
            <bdi className="break-words">{t(entry.nameKey)}</bdi>
          </span>
          <DoorSoonBadge id={id} />
        </div>
        <p className={cn('text-xs', built ? 'text-ink-700' : 'text-ink-600')}>{t(entry.bodyKey)}</p>
      </div>
    </li>
  );
}
