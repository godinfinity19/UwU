import 'server-only';

import { z } from 'zod';

import { fail, readFailed, type Failure } from '@/lib/action-result';
import { decryptSecret } from '@/lib/crypto/encryption';
import type { EngineError } from '@/lib/engines';
import type { Door } from '@/lib/templates/content-repost/engine';
import { deriveRunKey } from '@/lib/templates/content-repost/run-key';
import { isolate } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

import { engineFailure, isFailure, reachConnection, type Reached, type Session } from '../engines/access';

import { CLIPS_TEMPLATE } from './clips-model';

/**
 * ── The steps the clips actions and the clip route share ────────────────────
 *
 * A run of this template in the caller's organization, and the connection's
 * doors for it. Nothing here writes; the actions that write create the
 * service-role client themselves (`ME-20`). Reads go through the person's own
 * client, scoped by `org_id` besides (row-level security is the second lock).
 */

/** One name for the template on both sides: the page's own, which is client-safe. */
export { CLIPS_TEMPLATE };

const NOT_FOUND = 404;

/** A connection reached for this template: its row and key (`access.ts`), and its doors with the run key. */
export type Opened = { readonly reached: Reached; readonly door: Door };

/**
 * A stored run of this template in the caller's organization: the run, and an install of the content-repost
 * template it belongs to. A run of any other workflow is not found here.
 */
export async function findClipsRun(s: Session, runId: unknown): Promise<WorkflowRunRow | Failure> {
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('clips.err.notFound');

  const { data: run, error } = await s.supabase.from('workflow_runs').select('*').eq('org_id', s.orgId).eq('id', id.data).maybeSingle();
  if (error) return readFailed('clips', 'workflow_runs', error);
  if (!run?.install_id) return fail('clips.err.notFound');

  const { data: install, error: installError } = await s.supabase
    .from('workflow_installs')
    .select('id')
    .eq('org_id', s.orgId)
    .eq('id', run.install_id)
    .eq('template_id', CLIPS_TEMPLATE)
    .maybeSingle();
  if (installError) return readFailed('clips', 'workflow_installs', installError);
  return install ? run : fail('clips.err.notFound');
}

/**
 * A connection of the caller's organization reached (`reachConnection`: re-vetted, paced, its key decrypted)
 * with the run key derived from its webhook secret, for the one engine call that follows. Only an n8n engine
 * runs this template, and only a connection with a webhook secret has a run key.
 */
export async function openDoor(s: Session, connectionId: unknown): Promise<Opened | Failure> {
  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;
  const { row } = reached;
  if (row.engine !== 'n8n') return fail('clips.err.notN8n');
  if (!row.webhook_secret_ciphertext) return fail('clips.err.notSetUp');
  const runKey = await deriveRunKey(decryptSecret(row.webhook_secret_ciphertext));
  return { reached, door: { baseUrl: row.base_url, runKey } };
}

/**
 * What a person reads when a door refused or failed. A door that refuses the token (401, 403) holds another
 * run key, and the start door missing (404) is a template not set up: both are set up again. A run the engine
 * does not know is not found. The network's own failures keep the engine's words (`engineFailure`).
 */
export function doorFailure(error: EngineError, door: 'start' | 'view'): Failure {
  switch (error.kind) {
    case 'unauthorized':
    case 'forbidden':
      return fail('clips.err.notSetUp');
    case 'rejected':
      if (error.status === NOT_FOUND) return fail(door === 'start' ? 'clips.err.notSetUp' : 'clips.err.notFound');
      return fail('clips.err.engine', { detail: isolate(error.detail || `HTTP ${error.status}`) });
    case 'malformed':
      return fail('clips.err.engine', { detail: isolate(error.detail) });
    default:
      return engineFailure(error);
  }
}
