'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import { readStoryAutomation, saveStoryAutomation, type StoryAutomationView } from '@/lib/automation/automations';
import { readStoriesSettings } from '@/lib/automation/settings';

import { session } from '../../engines/access';

/**
 * ── Full StoryX from the page (ADR-139, ADR-141) ─────────────────────────────
 *
 * The settings window's two doors: any member reads how the automation stands; a role that may manage workflows saves
 * it, and turning it on takes the person's statement that the channel's videos are theirs to reuse. What a page sends
 * is read again here with the automation's own schema (`lib/automation/settings.ts`), never trusted.
 */

const installId = z.guid();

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
