import 'server-only';

import type { Failure } from '@/lib/action-result';
import { keepRunFor, type InstallRef } from '@/lib/runs/keep-run';
import type { HooksRequest } from '@/lib/templates/content-repost/hooks';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import type { WorkflowRunRow } from '@/types/db';

import type { Session } from '../engines/access';

export type { InstallRef };

/**
 * The run the engine started for a person's start, kept for their organisation (`lib/runs/keep-run.ts`): the row
 * its own first report may already have made is read through the person's own client.
 */
export async function keepRun(s: Session, install: InstallRef, engineRunId: string, request: RunRequest | HooksRequest): Promise<Pick<WorkflowRunRow, 'id'> | Failure> {
  return keepRunFor(s.orgId, install, engineRunId, request, s.supabase);
}
