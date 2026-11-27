'use client';

import Link from 'next/link';
import { useId } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { PLATFORM_ORDER, PLATFORM_REGISTRY, shownAccountName, type SocialPlatformId } from '@/lib/publishing/platforms';
import { Icon } from '@/components/ui/Icon';
import { PlatformMark } from '@/components/ui/PlatformMark';
import { PlatformSoonBadge } from '@/components/ui/SoonBadge';

import { takesFormat, type SetupDraft } from './setup-model';
import { ROW, TileIcon, type Account, type AccountsState, type Change } from './setup-parts';

/* ── The setup window's fourth step: the publishing (ADR-114 #8 and #9) ────── */

/**
 * Where the clips are meant to go: every platform the product means to publish to, the organization's accounts
 * on the built ones to tick, and the rule that holds whatever is ticked: a clip is published when a person
 * says so, never by itself.
 */
export function PublishingStep({ draft, onChange, accounts }: { draft: SetupDraft; onChange: Change; accounts: AccountsState }) {
  const t = useT();
  const chosen = new Set(draft.destinations);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({ destinations: [...next] });
  };

  // a stories run goes only where stories are published (StoryX, ADR-141)
  const stories = draft.format === 'stories';
  const platforms = PLATFORM_ORDER.filter((id) => takesFormat(draft.format, id));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-ink-700">{t(stories ? 'runsetup.pub.body.storyx' : 'runsetup.pub.body')}</p>
      {accounts.state === 'read' ? null : (
        <p role="status" className="flex items-start gap-1.5 text-xs text-ink-600">
          <Icon name={accounts.state === 'reading' ? 'spinner' : 'info'} size={12} className="mt-[2px] shrink-0" />
          {t(accounts.state === 'reading' ? 'runsetup.pub.reading' : 'runsetup.pub.unread')}
        </p>
      )}
      <ul className="flex flex-col">
        {platforms.map((id) => (
          <PlatformRow key={id} id={id} accounts={accounts.state === 'read' ? accounts.accounts : null} chosen={chosen} onToggle={toggle} />
        ))}
      </ul>
      {stories ? (
        // Meta's own switch, which its API does not offer: said plainly, never drawn as a control that does nothing
        <p className="flex items-start gap-2 rounded-in border border-dashed border-ink-200 px-3.5 py-3 text-xs leading-relaxed text-ink-600">
          <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
          <span>
            <span className="font-semibold text-ink-700">{t('runsetup.story.reel')}: </span>
            {t('runsetup.story.reel.why')}
          </span>
        </p>
      ) : null}
      <div className="glass-tile flex items-start gap-3 rounded-in p-3.5">
        <TileIcon name="shield" />
        <div className="min-w-0">
          <p className="text-body font-semibold text-ink-900">{t('runsetup.pub.approval.title')}</p>
          <p className="text-xs leading-relaxed text-ink-700">{t('runsetup.pub.approval.body')}</p>
        </div>
      </div>
    </div>
  );
}

/** One platform: its accounts to tick where it is built and has any, the way to connect one where it has none, and "Soon" where it is not built. */
function PlatformRow({
  id,
  accounts,
  chosen,
  onToggle,
}: {
  id: SocialPlatformId;
  /** the organization's accounts; null while they are not known */
  accounts: readonly Account[] | null;
  chosen: ReadonlySet<string>;
  onToggle: (accountId: string) => void;
}) {
  const t = useT();
  const nameId = useId();
  const entry = PLATFORM_REGISTRY[id];
  const soon = entry.state === 'soon';
  const mine = accounts?.filter((account) => account.platform === id) ?? [];

  return (
    <li className={ROW}>
      <div role="group" aria-labelledby={nameId} aria-disabled={soon || undefined} className="flex flex-wrap items-start gap-3">
        <PlatformMark id={id} size="sm" />
        <div className="min-w-[min(100%,11rem)] flex-1 self-center">
          <h4 id={nameId} className={cn('text-body font-semibold', soon ? 'text-ink-600' : 'text-ink-900')}>
            <bdi>{entry.name}</bdi>
          </h4>
          {soon || accounts === null ? null : mine.length === 0 ? (
            <p className="text-xs text-ink-600">
              {t('runsetup.pub.none')}
              {' · '}
              <Link href="/publishing" className="font-medium text-brand-700 hover:underline">
                {t('runsetup.pub.connect')}
              </Link>
            </p>
          ) : (
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {mine.map((account) => (
                <li key={account.id}>
                  <label className="flex items-start gap-2.5 text-body text-ink-900">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-brand-600"
                      checked={chosen.has(account.id)}
                      disabled={account.status !== 'connected'}
                      onChange={() => onToggle(account.id)}
                    />
                    <span className="min-w-0">
                      <bdi className="break-words">{shownAccountName(account)}</bdi>
                      {account.status === 'connected' ? null : <span className="block text-xs text-critical-ink">{t('pubstate.needsSignIn')}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        {soon ? <PlatformSoonBadge id={id} className="self-center" /> : null}
      </div>
    </li>
  );
}
