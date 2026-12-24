import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import type { PublishedByRun } from '@/lib/publishing/published';
import { readPublishedByRun } from '@/lib/publishing/run-publishing';
import { inAutomaticCountries } from '@/lib/templates/content-repost/automatic';
import { trialDoorsOf } from '@/lib/templates/content-repost/door-trials';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { OpenDoors } from '@/lib/templates/content-repost/open-doors';

import { session } from '../../engines/access';
import { LongToShortsView } from './long-to-shorts-view';

export const metadata: Metadata = { title: 'Long to Shorts — UwUMat9' };
export const dynamic = 'force-dynamic';

const runId = z.guid();

/** What the page draws of the active organisation beside its workspace. */
type OfOrg = {
  /** where each run sent its clips (ADR-148): History's cards and the Insights tab draw it; null when it cannot be read */
  readonly published: PublishedByRun | null;
  /** the ways it tries before everyone (`door-trials.ts`) */
  readonly trial: readonly DoorId[];
};

/**
 * Both in one read of who is asking. An organisation that is not known has neither; a read that fails leaves a card to
 * say only how its run ended, and the server has logged why.
 */
async function readOfOrg(): Promise<OfOrg> {
  const s = await session();
  if (isFailure(s)) return { published: null, trial: [] };
  const published = await readPublishedByRun(s.orgId);
  return { published: isFailure(published) ? null : published, trial: trialDoorsOf(s.orgId) };
}

/**
 * Long to Shorts, the workflow's own page (ADR-114). `?run=` opens one video's details at once: the Processing
 * page links a run of this workflow here. Only an id of the right shape is passed on; whether the run is this
 * organisation's is the server's question each time the details read it (`readClips`). The visitor's country,
 * as Cloudflare names it, only picks words and ways (ADR-173): it becomes one yes or no here and goes nowhere else.
 */
export default async function LongToShortsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [asked, { published, trial }, requestHeaders] = await Promise.all([
    searchParams.then((params) => runId.safeParse(params.run)),
    readOfOrg(),
    headers(),
  ]);
  return (
    <OpenDoors trial={trial}>
      <LongToShortsView
        openRun={asked.success ? asked.data : null}
        published={published}
        inside={inAutomaticCountries(requestHeaders.get('cf-ipcountry'))}
      />
    </OpenDoors>
  );
}
