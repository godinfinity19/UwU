import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';
import { failureOf, PLAIN_WORDS } from '@/lib/templates/content-repost/plain-words';
import { oneLine } from '@/lib/text';

/**
 * A run of ours that failed on its server, told where its end is written down: a run event (`live/run-ingest.ts`), a
 * page that asked (`clips-actions.ts`), or the automation's minute (`automation/conductor.ts`), whichever wrote it
 * first. The issue is the service's own word for why. The word comes from a customer's server, so one this build does
 * not list groups nothing by itself.
 */
export function tellRunFailed(runId: string, error: string | null): void {
  const { word } = failureOf(error);
  const why = word === null ? 'unsaid' : PLAIN_WORDS.has(word) ? word : 'unknown';
  const said = error === null ? 'no reason given' : oneLine(error);
  reportServerTrouble('run.failed', `[runs] run ${runId} failed on its server: ${said}`, 'warning', { why });
}
