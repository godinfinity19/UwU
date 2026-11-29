'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import {
  readClipsAutomation,
  readStoryAutomation,
  saveClipsAutomation,
  saveStoryAutomation,
  type ClipsAutomationView,
  type StoryAutomationView,
} from '@/lib/automation/automations';
import { readChannelPage, type ChannelPage } from '@/lib/automation/channel-page';
import { readClipsSettings, readStoriesSettings } from '@/lib/automation/settings';

import { session } from '../../engines/access';

/**
 * ── Full StoryX and the channel's videos from the page (ADR-139, ADR-141) ────
 *
 * The settings window's two doors: any member reads how the automation stands; a role that may manage workflows saves
 * it, and turning it on takes the person's statement that the channel's videos are theirs to reuse. What a page sends
 * is read again here with the automation's own schema (`lib/automation/settings.ts`), never trusted. Any member also
 * reads a page of a channel's videos for its tab (`readChannelPage`).
 */

const installId = z.guid();

const channelSchema = z.strictObject({
  accountId: z.guid().nullable(),
  // a list key: the instant as toISOString writes it and the video's id; `listSource` checks its shape again
  after: z.string().max(64).nullable(),
});

/** How full automation of clips stands on an install (ADR-143): any member reads it. */
export async function readFullClips(install: unknown): Promise<ActionResult<ClipsAutomationView>> {
  const s = await session();
  if (isFailure(s)) return s;
  const id = installId.safeParse(install);
  if (!id.success) return fail('clips.err.notSetUp');
  const view = await readClipsAutomation(s.orgId, id.data);
  return isFailure(view) ? view : ok(view);
}

/** Full automation of clips saved, read again with its own schema; turning it on takes the person's statement. */
export async function saveFullClips(input: unknown): Promise<ActionResult<ClipsAutomationView>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail('err.invalid');
  const settings = readClipsSettings(parsed.data.settings);
  if (!settings) return fail('err.invalid');
  const saved = await saveClipsAutomation(s.orgId, s.userId, { ...parsed.data, settings });
  if (saved !== true) return saved;
  revalidatePath('/workflows');
  const view = await readClipsAutomation(s.orgId, parsed.data.installId);
  return isFailure(view) ? view : ok(view);
}

/** A page of a channel's videos, newest first: the channel asked for, or the one full automation watches. */
export async function readChannelVideos(input: unknown): Promise<ActionResult<ChannelPage>> {
  const s = await session();
  if (isFailure(s)) return s;
  const parsed = channelSchema.safeParse(input);
  if (!parsed.success) return fail('err.invalid');
  const page = await readChannelPage(s.orgId, parsed.data, Date.now());
  return isFailure(page) ? page : ok(page);
}

const saveSchema = z.strictObject({
  installId: z.guid(),
  accountId: z.guid(),
  settings: z.unknown(),
  enabled: z.boolean(),
  rights: z.boolean(),
});

export async function readFullStoryX(install: unknown): Promise<ActionResult<StoryAutomationView>> {
  const s = await session();
  if (isFailure(s)) return s;
  const id = installId.safeParse(install);
  if (!id.success) return fail('clips.err.notSetUp');
  const view = await readStoryAutomation(s.orgId, id.data);
  return isFailure(view) ? view : ok(view);
}

export async function saveFullStoryX(input: unknown): Promise<ActionResult<StoryAutomationView>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail('err.invalid');
  const settings = readStoriesSettings(parsed.data.settings);
  if (!settings) return fail('err.invalid');

  const saved = await saveStoryAutomation(s.orgId, s.userId, { ...parsed.data, settings });
  if (saved !== true) return saved;
  revalidatePath('/workflows');
  const view = await readStoryAutomation(s.orgId, parsed.data.installId);
  return isFailure(view) ? view : ok(view);
}
