import { redirect } from 'next/navigation';
import { z } from 'zod';

import { LONG_TO_SHORTS_PATH } from '@/lib/templates/pages';

export const dynamic = 'force-dynamic';

const runId = z.guid();

/**
 * The clips module's old address (ADR-113). The workflow's page is named after the workflow now (ADR-114 #2),
 * and a link kept from before still lands on it, with the run it asked to open. Only an id of the right shape
 * is carried over.
 */
export default async function ClipsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<never> {
  const asked = runId.safeParse((await searchParams).run);
  redirect(asked.success ? `${LONG_TO_SHORTS_PATH}?run=${asked.data}` : LONG_TO_SHORTS_PATH);
}
