import 'server-only';

import { z } from 'zod';

import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';

import { portabilityErrorOf, type ExportAccess } from './errors';

/**
 * ── An export of a person's public videos, at Google's Data Portability API ──
 *
 * Started, asked about, tried again after it failed, and the authorization reset (developers.google.com/data-portability,
 * reference, read 2026-12-24), each with the person's access token. A write is never sent twice (`platform-http.ts`).
 * What the pages ask of the caller is not held here: a start within 24 hours of the consent, a state asked every 5 to
 * 60 minutes, addresses that end after 6 hours (asking again gives fresh ones), at most 3 retries. Not here yet:
 * nothing calls this, nothing keeps a job, and Google's `cancel` is not called. Met against `stand-in.ts` alone.
 */

const API = 'https://dataportability.googleapis.com/v1';
const RESOURCE = 'youtube.public_videos';
const ADDRESSES_MAX = 500;
const ADDRESS_MAX_LENGTH = 4096;

const jobId = z.string().min(1).max(256);

const startAnswer = z.object({ archiveJobId: jobId, accessType: z.string().max(64).optional() });
/** An access the pages do not name reads as unknown, never as a refusal: the job has started and its id must be kept. */
const ACCESS_TYPES = new Map<string, ExportAccess>([
  ['ACCESS_TYPE_TIME_BASED', 'time-based'],
  ['ACCESS_TYPE_ONE_TIME', 'one-time'],
]);

/** Google's states, a frozen list, in our words. */
const STATES = { IN_PROGRESS: 'in-progress', COMPLETE: 'complete', FAILED: 'failed', CANCELLED: 'cancelled' } as const;

const stateAnswer = z.object({
  state: z.enum(['IN_PROGRESS', 'COMPLETE', 'FAILED', 'CANCELLED']),
  urls: z.array(z.string().max(ADDRESS_MAX_LENGTH).startsWith('https://')).max(ADDRESSES_MAX).default([]),
});

/** An export as Google tells it: the signed addresses are there once it is complete. */
export type ExportState = { readonly state: 'in-progress' | 'complete' | 'failed' | 'cancelled'; readonly urls: readonly string[] };

function call<T>(accessToken: string, method: PlatformCall['method'], path: string, schema: z.ZodType<T>, json?: unknown): Promise<PlatformResult<T>> {
  return platformCall({ url: `${API}/${path}`, method, headers: { authorization: `Bearer ${accessToken}` }, json }, schema, portabilityErrorOf);
}

const archiveJob = (id: string): string => `archiveJobs/${encodeURIComponent(id)}`;

/** A new export of the person's public videos: its job, and whether the grant allows another one later. */
export async function startExport(accessToken: string): Promise<PlatformResult<{ readonly jobId: string; readonly access: ExportAccess | null }>> {
  const answer = await call(accessToken, 'POST', 'portabilityArchive:initiate', startAnswer, { resources: [RESOURCE] });
  if (!answer.ok) return answer;
  return platformOk({ jobId: answer.value.archiveJobId, access: ACCESS_TYPES.get(answer.value.accessType ?? '') ?? null });
}

/** How an export is; a complete one is answered with fresh addresses every time. */
export async function readExportState(accessToken: string, id: string): Promise<PlatformResult<ExportState>> {
  const answer = await call(accessToken, 'GET', `${archiveJob(id)}/portabilityArchiveState`, stateAnswer);
  return answer.ok ? platformOk({ state: STATES[answer.value.state], urls: answer.value.urls }) : answer;
}

/** A failed export started again, as a new job. */
export async function retryExport(accessToken: string, id: string): Promise<PlatformResult<{ readonly jobId: string }>> {
  const answer = await call(accessToken, 'POST', `${archiveJob(id)}:retry`, z.object({ archiveJobId: jobId }));
  return answer.ok ? platformOk({ jobId: answer.value.archiveJobId }) : answer;
}

/**
 * The authorization reset: the grant is revoked and the videos may be exported again. Only for a person who asked for
 * it: Google's page says it revokes the scopes the person granted, and whether that ends the YouTube connection of the
 * same project has not been tried.
 */
export async function resetPortabilityAuthorization(accessToken: string): Promise<PlatformResult<void>> {
  const answer = await call(accessToken, 'POST', 'authorization:reset', z.unknown());
  return answer.ok ? platformOk(undefined) : answer;
}
