import 'server-only';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import type { StartChoices } from '@/lib/templates/content-repost/engine';

import { CLIPS_SETTINGS_VERSION, STORIES_SETTINGS_VERSION } from './defaults';
import type { JobPlan } from './settings';

/**
 * ── A pasted link through the pipeline (ADR-143) ─────────────────────────────
 *
 * The owner's words: the only difference between a pasted link and full automation is the loop at the start. So a run
 * a person starts by its link is given the same job full automation gives a video it finds, with the plan its run was
 * started with: its clips' or stories' hook lines written and burned (ADR-152), and a clip's words written and each
 * kept as a draft, all waiting for the person's go. The job waits for the run where full automation's would, and is
 * held once per run.
 */

const MINUTE_MS = 60_000;
/** How long a run is first left before the job looks at it: a run takes minutes to make anything. */
export const FIRST_LOOK_MS = 3 * MINUTE_MS;

/** The plan a pasted link's job carries: what its run was started with, its clips and stories waiting as drafts. */
/**
 * The plan of a run a person started by its link. `drawn` says the run's own workflow writes its hook lines and
 * draws them in its render (ADR-166): the job then burns no second line over them.
 */
export function planForLink(started: StartChoices, destinations: readonly string[], locale: 'en' | 'ar', drawn = false): JobPlan {
  if (started.format === 'stories') {
    return {
      v: 1,
      format: 'stories',
      stories: {
        v: STORIES_SETTINGS_VERSION,
        style: started.style,
        count: started.count,
        quality: started.quality,
        hooks: true,
        destinations: [...destinations],
        stories: { facebook: { aiLabel: false }, instagram: { aiLabel: false } },
        publish: { mode: 'drafts' },
      },
    };
  }
  return {
    v: 1,
    format: 'clips',
    clips: {
      v: CLIPS_SETTINGS_VERSION,
      count: started.count,
      quality: started.quality,
      ...(started.seconds !== undefined ? { seconds: started.seconds } : {}),
      hooks: !drawn,
      destinations: [...destinations],
      youtubePrivacy: 'public',
      pinterestBoards: {},
      locale,
      publish: { mode: 'drafts' },
    },
  };
}

/** The job of a run a person started by its link, once per run; true once it is there. */
export async function queueManualJob(orgId: string, installId: string, runId: string, plan: JobPlan, nowMs: number): Promise<true | Failure> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('automation_jobs').insert({
    id: crypto.randomUUID(),
    org_id: orgId,
    trigger: 'manual',
    install_id: installId,
    run_id: runId,
    settings: plan,
    step: 'make',
    next_at: new Date(nowMs + FIRST_LOOK_MS).toISOString(),
  });
  // the start was delivered twice: the run's job is already there
  if (error?.code === UNIQUE_VIOLATION) return true;
  return error ? saveFailed(error) : true;
}

/** A press on "Process video" for a video picked from the channel: what it asks for, and the person's word for another. */
export type PickedStart = { readonly installId: string; readonly videoRowId: string; readonly plan: JobPlan; readonly evenIfRunning: boolean };

/**
 * The job of a video picked from the channel, whose file Google hands over (`from-google.ts`): its run is still to
 * start, so it begins at the first step and names the listed video. The same press delivered twice is one job: its id is
 * what was asked and the minute it was.
 */
export async function queuePickedVideo(orgId: string, { installId, videoRowId, plan, evenIfRunning }: PickedStart, nowMs: number): Promise<{ readonly jobId: string } | Failure> {
  const id = await uuidOf(JSON.stringify([orgId, installId, videoRowId, plan, evenIfRunning, Math.floor(nowMs / MINUTE_MS)]));
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('automation_jobs').insert({
    id,
    org_id: orgId,
    trigger: 'manual',
    install_id: installId,
    video_row_id: videoRowId,
    settings: plan,
    step: 'start',
    next_at: new Date(nowMs).toISOString(),
  });
  return error && error.code !== UNIQUE_VIOLATION ? saveFailed(error) : { jobId: id };
}

/** Whether a video picked from the channel still waits for Google, by its YouTube id: the list may hold it under more than one source. */
export async function isPickedWaiting(orgId: string, videoId: string): Promise<boolean | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: listed, error: listedError } = await admin.from('channel_videos').select('id').eq('org_id', orgId).eq('video_id', videoId);
  if (listedError) return readFailed('clips start', 'channel_videos', listedError);
  const rows = (listed ?? []).map((row) => row.id);
  if (rows.length === 0) return false;
  const { data, error } = await admin.from('automation_jobs').select('id').eq('org_id', orgId).eq('trigger', 'manual').eq('step', 'start').in('video_row_id', rows).limit(1);
  return error ? readFailed('clips start', 'automation_jobs', error) : (data ?? []).length > 0;
}

/** A UUID made of a text: the same for the same text (RFC 9562, version 8). */
async function uuidOf(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 16);
  digest[6] = (digest[6]! & 0x0f) | 0x80;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
