import type { Metadata } from 'next';
import { z } from 'zod';

import { ClipsModule } from '../clips-module';

export const metadata: Metadata = { title: 'Clips — UwUMat9' };
export const dynamic = 'force-dynamic';

const runId = z.guid();

/**
 * Clips from a YouTube video, the module (ADR-113). `?run=` opens one video's details at once: the Processing
 * page links a clips run here. Only an id of the right shape is passed on; whether the run is this
 * organisation's is the server's question each time the details read it (`readClips`).
 */
export default async function ClipsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const asked = runId.safeParse((await searchParams).run);
  return <ClipsModule openRun={asked.success ? asked.data : null} />;
}
