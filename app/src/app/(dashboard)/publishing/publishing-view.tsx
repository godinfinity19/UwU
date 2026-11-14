'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import type { PublishingAccountStatus, PublishingPlatform } from '@/types/db';

import { chooseMetaPage, disconnectAccount, discardMetaChoice, startMetaConnect } from './actions';

/**
 * The accounts clips are published to (ADR-108): Meta's sign-in, the choice of a Page when the person manages
 * several, and the accounts connected. Every control calls a server action that checks the role again; the
 * page only offers what `can()` allows. No token reaches this component: an account is its name and state.
 */

export type MetaOutcome = 'connected' | 'choose' | 'none' | 'denied' | 'failed';

/** An account as this page shows it. */
export type ShownAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly name: string;
  readonly handle: string | null;
  readonly parentId: string | null;
  readonly status: PublishingAccountStatus;
};

/** A Page offered to choose from: never its token. */
export type ShownPage = { readonly id: string; readonly name: string; readonly instagram: string | null; readonly canPublish: boolean };

export type PublishingProps = {
  readonly accounts: readonly ShownAccount[];
  readonly choice: readonly ShownPage[] | null;
  readonly outcome: MetaOutcome | null;
  /** whether this installation can sign in with Meta at all */
  readonly available: boolean;
  /** what could not be read, in our words */
  readonly problem: MessageKey | null;
};

const OUTCOME_TONE = { connected: 'ok', choose: 'info', none: 'warn', denied: 'info', failed: 'bad' } as const satisfies Record<MetaOutcome, 'ok' | 'info' | 'warn' | 'bad'>;
const STATUS_TONE = { connected: 'ok', error: 'bad' } as const satisfies Record<PublishingAccountStatus, Tone>;

export function PublishingView({ accounts, choice, outcome, available, problem }: PublishingProps) {
  const t = useT();
  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader title={t('pub.title')} lede={t('pub.lede')} />
      </RevealItem>
      {outcome ? (
        <RevealItem>
          <Callout tone={OUTCOME_TONE[outcome]} icon={outcome === 'connected' ? 'check' : 'info'}>
            {t(`pub.meta.outcome.${outcome}`)}
          </Callout>
        </RevealItem>
      ) : null}
      {problem ? (
        <RevealItem>
          <Callout tone="bad">{t(problem)}</Callout>
        </RevealItem>
      ) : null}
      <RevealItem>
        <MetaCard available={available} connected={accounts.some((account) => account.platform === 'facebook')} />
      </RevealItem>
      {choice ? (
        <RevealItem>
          <ChoiceCard pages={choice} />
        </RevealItem>
      ) : null}
      <RevealItem>
        <AccountsCard accounts={accounts} />
      </RevealItem>
    </RevealGroup>
  );
}

/** An action's answer as a toast, and the page read again from the server. */
function useAnswer(): (res: ActionResult) => void {
  const t = useT();
  const router = useRouter();
  const { toast } = useWorkspace();
  return (res) => {
    toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
    router.refresh();
  };
}

function MetaCard({ available, connected }: { available: boolean; connected: boolean }) {
  const t = useT();
  const { toast } = useWorkspace();
  const mayManage = can(useRole(), 'publishing.manage');
  const [pending, start] = useTransition();

  const connect = () =>
    start(async () => {
      const res = await startMetaConnect();
      if (res.ok) window.location.assign(res.value.url);
      else toast('bad', t(res.key, res.params));
    });

  return (
    <Card>
      <CardHead title={t('pub.meta.title')} />
      <p className="text-body text-ink-700">{t('pub.meta.body')}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!available ? (
          <p className="text-body text-ink-600">{t('pub.meta.unavailable')}</p>
        ) : mayManage ? (
          <Button variant={connected ? 'outline' : 'solid'} icon="link" disabled={pending} onClick={connect}>
            {pending ? t('pub.meta.opening') : connected ? t('pub.meta.reconnect') : t('pub.meta.connect')}
          </Button>
        ) : (
          <p className="text-body text-ink-600">{t('pub.admin')}</p>
        )}
      </div>
    </Card>
  );
}

function ChoiceCard({ pages }: { pages: readonly ShownPage[] }) {
  const t = useT();
  const answer = useAnswer();
  const mayManage = can(useRole(), 'publishing.manage');
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  const choose = (id: string) => {
    setBusy(id);
    start(async () => {
      answer(await chooseMetaPage(id));
      setBusy(null);
    });
  };

  return (
    <Card>
      <CardHead title={t('pub.meta.choose.title')} sub={String(pages.length)} />
      <ul className="flex flex-col">
        {pages.map((page) => (
          <li key={page.id} className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="min-w-[min(100%,14rem)] flex-1">
              <p dir="auto" className="break-words text-body font-semibold text-ink-900 align-page">
                {page.name}
              </p>
              <p className="text-sm text-ink-600">
                {!page.canPublish
                  ? t('pub.meta.choose.cannot')
                  : page.instagram
                    ? t('pub.meta.choose.instagram', { handle: page.instagram })
                    : t('pub.meta.choose.noInstagram')}
              </p>
            </div>
            {mayManage && page.canPublish ? (
              <Button size="sm" variant="solid" disabled={pending} onClick={() => choose(page.id)}>
                {busy === page.id ? t('action.working') : t('pub.meta.choose.use')}
                <span className="sr-only"> — {page.name}</span>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {mayManage ? (
        <div className="mt-3">
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => answer(await discardMetaChoice()))}>
            {t('action.cancel')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function AccountsCard({ accounts }: { accounts: readonly ShownAccount[] }) {
  const t = useT();
  return (
    <Card>
      <CardHead title={t('pub.accounts.title')} sub={accounts.length > 0 ? String(accounts.length) : undefined} />
      {accounts.length === 0 ? (
        <p className="text-body text-ink-600">{t('pub.accounts.none')}</p>
      ) : (
        <ul className="flex flex-col">
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} pageName={accounts.find((page) => page.id === account.parentId)?.name ?? null} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function AccountRow({ account, pageName }: { account: ShownAccount; pageName: string | null }) {
  const t = useT();
  const answer = useAnswer();
  const { openOverlay } = useWorkspace();
  const mayManage = can(useRole(), 'publishing.manage');
  const shownName = account.platform === 'instagram' && account.handle ? `@${account.handle}` : account.name;

  const confirmRemove = () =>
    openOverlay({
      kind: 'confirm',
      title: t('pub.account.removeTitle', { name: shownName }),
      body: t('pub.account.removeBody'),
      confirmLabel: t('pub.account.remove'),
      tone: 'danger',
      onConfirm: async () => answer(await disconnectAccount(account.id)),
    });

  return (
    <li className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p className="text-xs font-medium text-ink-600">{t(account.platform === 'facebook' ? 'pub.account.facebook' : 'pub.account.instagram')}</p>
        <p dir="auto" className="break-words text-body font-semibold text-ink-900 align-page">
          {shownName}
        </p>
        {account.platform === 'instagram' && pageName ? (
          <p className="text-sm text-ink-600">{t('pub.account.via', { page: pageName })}</p>
        ) : null}
        {account.status === 'error' ? (
          <p role="status" className="mt-1 rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
            {t('pub.account.needsSignIn')}
          </p>
        ) : null}
      </div>
      <StatusPill tone={STATUS_TONE[account.status]}>{t(account.status === 'connected' ? 'pubstate.connected' : 'pubstate.needsSignIn')}</StatusPill>
      {mayManage ? (
        <Button size="sm" variant="ghost" onClick={confirmRemove}>
          {t('pub.account.remove')}
          <span className="sr-only"> — {shownName}</span>
        </Button>
      ) : null}
    </li>
  );
}
