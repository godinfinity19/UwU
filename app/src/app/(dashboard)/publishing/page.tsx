import type { Metadata } from 'next';
import { cookies } from 'next/headers';

import { isFailure } from '@/lib/action-result';
import { metaSettings } from '@/lib/env';
import { listAccounts } from '@/lib/publishing/accounts';
import { META_PICK_COOKIE, pendingChoice } from '@/lib/publishing/meta-flow';

import { session } from '../engines/access';

import { PublishingView, type MetaOutcome, type PublishingProps } from './publishing-view';

export const metadata: Metadata = { title: 'Publishing — UwUMat9' };
export const dynamic = 'force-dynamic';

const OUTCOMES: readonly MetaOutcome[] = ['connected', 'choose', 'none', 'denied', 'failed'];

/**
 * The accounts clips are published to, read on the server for the person's organisation (ADR-108): the
 * accounts connected, and the Pages waiting to be chosen from when a sign-in left several. The word Meta's
 * callback sent the person back with (`?meta=`) is shown once, as one of ours.
 */
export default async function PublishingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const said = (await searchParams).meta;
  const outcome = OUTCOMES.find((known) => known === said) ?? null;
  const settings = metaSettings();
  const empty: PublishingProps = { accounts: [], choice: null, outcome, available: settings.ok, problem: null };

  const s = await session();
  if (isFailure(s)) return <PublishingView {...empty} problem={s.key} />;

  const accounts = await listAccounts(s.orgId);
  const jar = await cookies();
  const choice = settings.ok ? await pendingChoice(jar.get(META_PICK_COOKIE)?.value, s, settings.appSecret) : null;

  return (
    <PublishingView
      accounts={isFailure(accounts) ? [] : accounts}
      choice={choice === null || isFailure(choice) ? null : choice}
      outcome={outcome}
      available={settings.ok}
      problem={isFailure(accounts) ? accounts.key : choice !== null && isFailure(choice) ? choice.key : null}
    />
  );
}
