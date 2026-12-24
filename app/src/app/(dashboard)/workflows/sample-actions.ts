'use server';

import { z } from 'zod';

import { isFailure, ok, readFailed, type ActionResult } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { sampleOf } from '@/lib/templates/content-repost/sample';

import { session } from '../engines/access';

import { CLIPS_TEMPLATE } from './clips-access';

/**
 * ── The workspace's sample, for the page that offers it ─────────────────────
 *
 * The video a first run can start on with no upload (`sample.ts`), as the page shows it before a start. It is read from
 * the install in the caller's organization and from the lists the workspace keeps; YouTube and the engine are asked
 * nothing, and nothing is written. What a start uses of it is read again by the start itself (`startFromVideo`).
 */

/** The sample as a page shows it: `picture` is its picture's address on this origin, null when no list holds its video. */
export type SampleView = { readonly title: string; readonly picture: string | null; readonly fileName: string; readonly sizeBytes: number };

/**
 * The sample of an install a start would take (active, of this template, of the caller's organization), or null when
 * there is none. Any member: the page it is offered on is for everyone in the organization.
 */
export async function readSample(installId: string): Promise<ActionResult<SampleView | null>> {
  const s = await session();
  if (isFailure(s)) return s;

  const id = z.guid().safeParse(installId);
  if (!id.success) return ok(null);
  const { data: install, error } = await s.supabase
    .from('workflow_installs')
    .select('config')
    .eq('org_id', s.orgId)
    .eq('id', id.data)
    .eq('template_id', CLIPS_TEMPLATE)
    .eq('status', 'active')
    .maybeSingle();
  if (error) return readFailed('clips sample', 'workflow_installs', error);

  const sample = sampleOf(install?.config);
  if (!sample) return ok(null);
  const listed = await listedVideo(s.orgId, sample.videoId);
  return ok({
    title: listed?.title || sample.fileName,
    picture: listed ? `/api/channel-videos/${encodeURIComponent(listed.id)}/picture` : null,
    fileName: sample.fileName,
    sizeBytes: sample.fileSizeBytes,
  });
}

/**
 * A video's row on this organization's kept lists, or null when none holds it. It gives the sample its title and
 * picture and nothing more, so a read that failed costs only those, and the server's log says why.
 */
async function listedVideo(orgId: string, videoId: string): Promise<{ readonly id: string; readonly title: string } | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('id, title').eq('org_id', orgId).eq('video_id', videoId).limit(1).maybeSingle();
  if (error) console.error(`[clips sample] its video could not be read from the lists: ${error.code ?? ''} ${error.message}`);
  return data ?? null;
}
