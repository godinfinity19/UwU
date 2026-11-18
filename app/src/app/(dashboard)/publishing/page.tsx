import type { Metadata } from 'next';
import { cookies } from 'next/headers';

import { isFailure } from '@/lib/action-result';
import { metaSettings, tiktokSettings, youtubeSettings } from '@/lib/env';
import { listAccounts } from '@/lib/publishing/accounts';
import { META_PICK_COOKIE, pendingChoice } from '@/lib/publishing/meta-flow';
import { SIGN_IN_OUTCOMES, SIGN_IN_PLATFORMS } from '@/lib/publishing/sign-in';

import { session } from '../engines/access';

import type { Availability } from './platform-kinds';
import { PublishingView, type MetaOutcome, type PublishingProps, type SignInReturn } from './publishing-view';

export const metadata: Metadata = { title: 'Publishing — UwUMat9' };
export const dynamic = 'force-dynamic';

const OUTCOMES: readonly MetaOutcome[] = ['connected', 'choose', 'none', 'denied', 'failed'];

type Params = Record<string, string | string[] | undefined>;

/** The word Google's or TikTok's callback sent the person back with (`?youtube=`, `?tiktok=`), when it is one of ours. */
function signInReturnOf(params: Params): SignInReturn | null {
  for (const platform of SIGN_IN_PLATFORMS) {
    const outcome = SIGN_IN_OUTCOMES.find((known) => known === params[platform]);
    if (outcome) return { platform, outcome };
  }
  return null;
}

/**
 * The accounts clips are published to, read on the server for the person's organisation (ADR-108, ADR-118): the
 * accounts connected, and the Pages waiting to be chosen from when a Meta sign-in left several. The word a callback
 * sent the person back with (`?meta=`, `?youtube=`, `?tiktok=`) is shown once, as one of ours, and each app says
 * whether it can be signed in through on this installation.
 */
export default async function PublishingPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const outcome = OUTCOMES.find((known) => known === params.meta) ?? null;
  const signIn = signInReturnOf(params);
  const settings = metaSettings();
  const availability: Availability = { meta: settings.ok, youtube: youtubeSettings().ok, tiktok: tiktokSettings().ok };
  const empty: PublishingProps = { accounts: [], choice: null, outcome, signIn, availability, problem: null };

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
      signIn={signIn}
      availability={availability}
      problem={isFailure(accounts) ? accounts.key : choice !== null && isFailure(choice) ? choice.key : null}
    />
  );
}
