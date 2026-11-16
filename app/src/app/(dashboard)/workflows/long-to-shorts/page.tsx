import type { Metadata } from 'next';
import { z } from 'zod';

import { LongToShortsView } from './long-to-shorts-view';

export const metadata: Metadata = { title: 'Long to Shorts — UwUMat9' };
export const dynamic = 'force-dynamic';

const runId = z.guid();

/**
 * Long to Shorts, the workflow's own page (ADR-114). `?run=` opens one video's details at once: the Processing
 * page links a run of this workflow here. Only an id of the right shape is passed on; whether the run is this
 * organisation's is the server's question each time the details read it (`readClips`).
 */
export default async function LongToShortsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asked = runId.safeParse((await searchParams).run);
  return <LongToShortsView openRun={asked.success ? asked.data : null} />;
}
