import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { readListed } from '@/lib/google-way';
import { CONSENT_OUTCOMES } from '@/lib/google-way/view';
import type { PublishedByRun } from '@/lib/publishing/published';
import { readPublishedByRun } from '@/lib/publishing/run-publishing';
import { inAutomaticCountries } from '@/lib/templates/content-repost/automatic';
import { isDoorOpenFor, trialDoorsOf } from '@/lib/templates/content-repost/door-trials';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { OpenDoors } from '@/lib/templates/content-repost/open-doors';

import { session } from '../../engines/access';
import { LongToShortsView, type BackFromGoogle } from './long-to-shorts-view';

export const metadata: Metadata = { title: 'Long to Shorts — UwUMat9' };
export const dynamic = 'force-dynamic';

const runId = z.guid();
const outcome = z.enum(CONSENT_OUTCOMES);

type Params = Readonly<Record<string, string | string[] | undefined>>;

/** What the page draws of the active organisation beside its workspace. */
type OfOrg = {
  /** where each run sent its clips (ADR-148): History's cards and the Insights tab draw it; null when it cannot be read */
  readonly published: PublishedByRun | null;
  /** the ways it tries before everyone (`door-trials.ts`) */
  readonly trial: readonly DoorId[];
  /** how the person came back from Google's consent (`auth/youtube/callback`); null on any other visit */
  readonly back: BackFromGoogle | null;
};

/**
 * Both in one read of who is asking. An organisation that is not known has neither; a read that fails leaves a card to
 * say only how its run ended, and the server has logged why.
 */
async function readOfOrg(params: Params): Promise<OfOrg> {
  const s = await session();
  if (isFailure(s)) return { published: null, trial: [], back: null };
  const [published, back] = await Promise.all([readPublishedByRun(s.orgId), readBack(s.orgId, params)]);
  return { published: isFailure(published) ? null : published, trial: trialDoorsOf(s.orgId), back };
}

/** The consent's outcome, one of ours, and the picked video where this organisation's lists hold it; nothing while the way is shut. */
async function readBack(orgId: string, params: Params): Promise<BackFromGoogle | null> {
  const said = outcome.safeParse(params.google);
  if (!said.success || !isDoorOpenFor(orgId, 'automatic')) return null;
  const row = runId.safeParse(params.video);
  const video = row.success ? await readListed(orgId, row.data) : null;
  if (video === null || isFailure(video)) return { outcome: said.data, picked: null };
  const { rowId, videoId, accountId, title, picture, seconds } = video;
  return { outcome: said.data, picked: { rowId, videoId, accountId, title, picture, seconds } };
}

/**
 * Long to Shorts, the workflow's own page (ADR-114). `?run=` opens one video's details at once: the Processing
 * page links a run of this workflow here. Only an id of the right shape is passed on; whether the run is this
 * organisation's is the server's question each time the details read it (`readClips`). The visitor's country,
 * as Cloudflare names it, only picks words and ways (ADR-173): it becomes one yes or no here and goes nowhere else.
 */
export default async function LongToShortsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const asked = runId.safeParse(params.run);
  const [{ published, trial, back }, requestHeaders] = await Promise.all([readOfOrg(params), headers()]);
  return (
    <OpenDoors trial={trial}>
      <LongToShortsView
        openRun={asked.success ? asked.data : null}
        published={published}
        // a workspace that tries the way is offered it wherever it is opened from
        inside={inAutomaticCountries(requestHeaders.get('cf-ipcountry')) || trial.includes('automatic')}
        back={back}
      />
    </OpenDoors>
  );
}
