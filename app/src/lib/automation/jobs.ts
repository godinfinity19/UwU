import 'server-only';

import { saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { StartChoices } from '@/lib/templates/content-repost/engine';

import { CLIPS_SETTINGS_VERSION, STORIES_SETTINGS_VERSION, type JobPlan } from './settings';

/**
 * ── A pasted link through the pipeline (ADR-143) ─────────────────────────────
 *
 * The owner's words: the only difference between a pasted link and full automation is the loop at the start. So a run
 * a person starts by its link is given the same job full automation gives a video it finds, with the plan its run was
 * started with: its clips' or stories' hook lines written and burned (ADR-152), and a clip's words written and each
 * kept as a draft, all waiting for the person's go. The job waits for the run where full automation's would, and is
 * held once per run.
 */

/** How long a run is first left before the job looks at it: a run takes minutes to make anything. */
export const FIRST_LOOK_MS = 3 * 60_000;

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
  if (error?.code === '23505') return true;
  return error ? saveFailed(error) : true;
}
