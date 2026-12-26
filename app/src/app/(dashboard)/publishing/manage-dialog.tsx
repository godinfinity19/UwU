'use client';

import { useState, type ReactNode } from 'react';

import { useRole } from '@/lib/org/role-context';
import { isolate } from '@/lib/text';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import type { MessageKey } from '@/lib/messages';
import { leavingFrom, leavingWords, type Leaving } from '@/lib/publishing/leaving-words';
import { accountStanding, PLATFORM_REGISTRY, shownAccountName } from '@/lib/publishing/platforms';
import { useSteadyId } from '@/lib/steady-id';
import { useWork } from '@/lib/use-work';
import { Button } from '@/components/ui/Button';
import { UndoButton } from '@/components/ui/UndoButton';
import { ChannelIdentity } from '@/components/ui/ChannelIdentity';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import type { PublishingPlatform } from '@/types/db';

import { disconnectAccount, readAccountLeaving } from './actions';
import {
  appOf,
  MANAGE_SUB,
  OPENING_WORDS,
  RULE_LINES,
  SCOPE_LINES,
  SECURITY_LINES,
  SIGN_IN_COMPANY,
  STANDING_TONE,
  STANDING_WORDS,
  type Availability,
} from './platform-kinds';
import { useAnswer, useConnect } from './publishing-hooks';
import type { ShownAccount } from './publishing-view';

type Section = 'accounts' | 'permissions' | 'publishing' | 'security';

const SECTIONS: readonly { id: Section; icon: IconName; title: MessageKey; sub: MessageKey }[] = [
  { id: 'accounts', icon: 'user', title: 'pub.manage.accounts', sub: 'pub.manage.accounts.sub' },
  { id: 'permissions', icon: 'key', title: 'pub.manage.permissions', sub: 'pub.manage.permissions.sub' },
  { id: 'publishing', icon: 'send', title: 'pub.manage.publishing', sub: 'pub.manage.publishing.sub' },
  { id: 'security', icon: 'shield', title: 'pub.manage.security', sub: 'pub.manage.security.sub' },
];

/**
 * A connected platform, managed in a window over the page (frame 01 B): its accounts, then what the sign-in may
 * do, what publishing does and where the sign-in is kept, one section open at a time. "Connect again" is Meta's
 * sign-in once more, the way back for an account Meta stopped accepting.
 */
export function ManageDialog({
  platform,
  accounts,
  availability,
  onClose,
}: {
  platform: PublishingPlatform;
  accounts: readonly ShownAccount[];
  availability: Availability;
  onClose: () => void;
}) {
  const t = useT();
  const mayManage = can(useRole(), 'publishing.manage');
  const app = appOf(platform);
  const available = availability[app];
  const { connect, pending } = useConnect(app);
  const [open, setOpen] = useState<Section | null>('accounts');
  const mine = accounts.filter((account) => account.platform === platform);
  const needsReconnect = mine.some((account) => account.status === 'error');
  const name = PLATFORM_REGISTRY[platform].name;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('pub.manage.title', { platform: name })}
      sub={t(MANAGE_SUB[app])}
      width={720}
      tall
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('action.close')}
          </Button>
          {mayManage && available ? (
            <Button variant={needsReconnect ? 'solid' : 'outline'} icon="refresh" disabled={pending} onClick={connect}>
              {pending ? t(OPENING_WORDS[app]) : t('pub.meta.reconnect')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {SECTIONS.map((section) => (
          <Disclosure
            key={section.id}
            section={section}
            company={SIGN_IN_COMPANY[app]}
            open={open === section.id}
            onToggle={() => setOpen(open === section.id ? null : section.id)}
          >
            {section.id === 'accounts' ? (
              <AccountList accounts={mine} all={accounts} />
            ) : section.id === 'permissions' ? (
              <ul className="flex flex-col gap-1.5">
                {SCOPE_LINES[app].map((words) => (
                  <li key={words} className="flex items-start gap-2 text-body text-ink-800">
                    <Icon name="check" size={13} className="mt-[4px] shrink-0 text-ink-600" />
                    {t(words)}
                  </li>
                ))}
              </ul>
            ) : section.id === 'publishing' ? (
              <Facts keys={RULE_LINES[app]} />
            ) : (
              <Facts keys={SECURITY_LINES[app]} />
            )}
          </Disclosure>
        ))}
      </div>
    </Modal>
  );
}

/** Plain lines, one fact each. */
function Facts({ keys }: { keys: readonly MessageKey[] }) {
  const t = useT();
  return (
    <ul className="flex flex-col gap-1.5">
      {keys.map((key) => (
        <li key={key} className="text-body leading-relaxed text-ink-800">
          {t(key)}
        </li>
      ))}
    </ul>
  );
}

/**
 * One section of the manage window: a heading whose button opens and closes it (the ARIA accordion pattern:
 * `aria-expanded`, `aria-controls`, and the panel a region named by its button). Four sections, so a region each.
 */
function Disclosure({
  section,
  company,
  open,
  onToggle,
  children,
}: {
  section: (typeof SECTIONS)[number];
  /** whose sign-in the window is about, for a line that names it */
  company: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const buttonId = useSteadyId();
  const panelId = useSteadyId();
  return (
    <div className="glass-tile rounded-in">
      <h3>
        <button
          id={buttonId}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex w-full items-center gap-3 rounded-in p-3 text-start transition-colors duration-150 ease-brand hover:bg-white/50"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
            <Icon name={section.icon} size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink-900">{t(section.title)}</span>
            <span className="block text-xs text-ink-600">{t(section.sub, { company })}</span>
          </span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} className="shrink-0 text-ink-600" />
        </button>
      </h3>
      {open ? (
        <div id={panelId} role="region" aria-labelledby={buttonId} className="px-3 pb-3 pt-1">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The platform's accounts, each with how it stands and, for a role that may, "Disconnect", asked again in place
 * (a second window over this one would be a dialog in a dialog for one yes). The question says what goes with the
 * account, read as it is asked (W-170): what waits here is cancelled, and a Reel Facebook holds still goes out.
 */
function AccountList({ accounts, all }: { accounts: readonly ShownAccount[]; all: readonly ShownAccount[] }) {
  const t = useT();
  if (accounts.length === 0) return <p className="text-body text-ink-700">{t('pub.manage.none')}</p>;
  return (
    <ul className="flex flex-col">
      {accounts.map((account) => (
        <AccountRow key={account.id} account={account} pageName={all.find((page) => page.id === account.parentId)?.name ?? null} />
      ))}
    </ul>
  );
}

export function AccountRow({ account, pageName }: { account: ShownAccount; pageName: string | null }) {
  const t = useT();
  const answer = useAnswer();
  const mayManage = can(useRole(), 'publishing.manage');
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [reading, startReading] = useWork();
  const [pending, start] = useWork();
  const shownName = shownAccountName(account);
  const standing = accountStanding(account);

  const ask = () =>
    startReading(async () => {
      // unread, the question still says that anything waiting is cancelled
      setLeaving(await leavingFrom(() => readAccountLeaving(account.id)));
      setAsking(true);
    });
  const remove = () =>
    start(async () => {
      const removed = await disconnectAccount(account.id);
      answer(removed);
      return removed.ok;
    });

  return (
    <li className="rule-dotted flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-[min(100%,12rem)] flex-1">
          {account.platform === 'youtube' ? (
            // a channel as YouTube shows it, its face and name opening it on YouTube
            <ChannelIdentity channel={account} className="w-fit max-w-full" />
          ) : (
            <>
              {/* a Page is named as one; every other account by its platform, a brand the same in both languages */}
              <p className="text-xs font-medium text-ink-600">{account.platform === 'facebook' ? t('pub.account.facebook') : PLATFORM_REGISTRY[account.platform].name}</p>
              <p dir="auto" className="break-words text-body font-semibold text-ink-900 align-page">
                {shownName}
              </p>
              {account.platform === 'instagram' && pageName && !account.unlinked ? <p className="text-sm text-ink-600">{t('pub.account.via', { page: pageName })}</p> : null}
            </>
          )}
        </div>
        <StatusPill tone={STANDING_TONE[standing]}>{t(STANDING_WORDS[standing])}</StatusPill>
        {mayManage && !asking ? (
          <Button size="sm" variant="ghost" aria-busy={reading} onClick={() => (reading ? undefined : ask())}>
            {reading ? t('action.working') : t('pub.account.remove')}
            <span className="sr-only"> — {shownName}</span>
          </Button>
        ) : null}
      </div>
      {standing !== 'connected' ? (
        <p role="status" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
          {standing === 'unlinked'
            ? t('pub.account.unlinked', { page: isolate(pageName ?? t('pub.account.facebook')) })
            : t('pub.account.needsSignIn', { company: SIGN_IN_COMPANY[appOf(account.platform)] })}
        </p>
      ) : null}
      {asking ? (
        <div role="group" aria-label={t('pub.account.removeTitle', { name: shownName })} className="rounded-in border border-ink-150 bg-white/80 p-3">
          <p className="text-body font-semibold text-ink-900">{t('pub.account.removeTitle', { name: shownName })}</p>
          <p className="mt-1 text-sm text-ink-700">
            {t('pub.account.removeBody')}
            {account.platform === 'facebook' ? ` ${t('pub.account.removeWithPage')}` : null}
            {leavingWords(t, leaving) ? ` ${leavingWords(t, leaving)}` : null}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
              {t('action.cancel')}
            </Button>
            <UndoButton
              label={pending ? t('action.working') : t('pub.account.remove')}
              doneLabel={t('undo.disconnected')}
              icon="unlink"
              tone="danger"
              context={shownName}
              disabled={pending}
              // Cancel, Escape and closing the window all take this question away, and each means "keep it"
              dropsOnLeave
              onCommit={remove}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}
