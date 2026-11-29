import 'server-only';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { SENSITIVE_TOPICS, type SensitiveTopic } from '@/lib/editor/words';
import { publishRequestSchema } from '@/lib/publishing/options/schema';
import type { PublishRequest } from '@/lib/publishing/options/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { ClipDraftRow, ClipDraftStatus } from '@/types/db';

/**
 * ── The drafts the pipeline prepares (migration 0029, phase 2 of the owner's critique of 2026-11-29) ──
 *
 * A draft is one clip's publish request, as the publish window would send it, prepared by the pipeline and waiting
 * for a person's go. It is kept once per clip of a run: a retried step or a second delivery of the minute writes
 * nothing over the one kept, so what a person may already be reading never changes under them. A run's drafts are
 * read in the organisation that asks, each request read again with the server's own schema (a request it no longer
 * takes, because a platform's rules changed since, reads as nothing to send). A draft moves on, sent or set aside,
 * only while it still waits. Scoped by the organisation it is handed, after the caller's own check: the action's
 * capability, or the minute's row.
 */

export type ClipDraft = {
  readonly id: string;
  readonly clip: number;
  /** the request as the server's schema reads it now; null when it no longer takes it */
  readonly request: PublishRequest | null;
  readonly written: boolean;
  readonly sensitive: readonly SensitiveTopic[];
  readonly status: ClipDraftStatus;
  readonly sentAt: string | null;
};

export type DraftToKeep = {
  readonly clip: number;
  readonly request: PublishRequest;
  readonly written: boolean;
  readonly sensitive: readonly SensitiveTopic[];
};

const isSensitive = (topic: string): topic is SensitiveTopic => (SENSITIVE_TOPICS as readonly string[]).includes(topic);

/** Each clip's request kept once; how many were kept now (a clip already kept is never written over). */
export async function keepDrafts(orgId: string, runId: string, jobId: string | null, drafts: readonly DraftToKeep[]): Promise<{ readonly kept: number } | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('clip_drafts').select('clip').eq('org_id', orgId).eq('run_id', runId);
  if (error) return readFailed('the drafts', 'clip_drafts', error);
  const kept = new Set((data ?? []).map((row) => row.clip as number));
  const fresh = drafts.filter((draft) => !kept.has(draft.clip));
  if (fresh.length === 0) return { kept: 0 };
  // each row's id is ours, as every insert here gives one: what is settled later is named by it
  const rows = fresh.map((draft) => ({
    id: crypto.randomUUID(),
    org_id: orgId,
    run_id: runId,
    job_id: jobId,
    clip: draft.clip,
    request: draft.request,
    written: draft.written,
    sensitive: [...draft.sensitive],
    status: 'ready' as const,
  }));
  const { error: insertError } = await admin.from('clip_drafts').insert(rows);
  // another delivery kept them first: they are the same clips of the same run
  if (insertError?.code === '23505') return { kept: 0 };
  return insertError ? saveFailed(insertError) : { kept: fresh.length };
}

/** A run's drafts, by clip, in the organisation that asks. */
export async function listDrafts(orgId: string, runId: string): Promise<ClipDraft[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('clip_drafts').select('*').eq('org_id', orgId).eq('run_id', runId).order('clip', { ascending: true });
  if (error) return readFailed('the drafts', 'clip_drafts', error);
  return ((data ?? []) as ClipDraftRow[]).map((row) => {
    const read = publishRequestSchema.safeParse(row.request);
    return {
      id: row.id,
      clip: row.clip,
      request: read.success ? read.data : null,
      written: row.written,
      sensitive: row.sensitive.filter(isSensitive),
      status: row.status,
      sentAt: row.sent_at,
    };
  });
}

/**
 * A draft sent or set aside, in its own organisation, only while it still waits; whether it moved. Set aside, its
 * request is emptied: the writer's words are kept only as a publication's (ADR-138, ADR-143), and the row stays so
 * the clip is never prepared again.
 */
export async function settleDraft(orgId: string, draftId: string, status: Exclude<ClipDraftStatus, 'ready'>, atIso: string): Promise<boolean | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('clip_drafts')
    .update(status === 'sent' ? { status, sent_at: atIso } : { status, sent_at: null, request: {} })
    .eq('org_id', orgId)
    .eq('id', draftId)
    .eq('status', 'ready')
    .select('id');
  if (error) return readFailed('a draft', 'clip_drafts', error);
  return (data ?? []).length === 1;
}
