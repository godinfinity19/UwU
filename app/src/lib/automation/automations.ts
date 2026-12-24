import 'server-only';

import { fail, isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { listAccounts, type PublishingAccount } from '@/lib/publishing/accounts';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { automaticOpen } from '@/lib/templates/content-repost/automatic';
import { STORY_PLATFORMS } from '@/lib/templates/content-repost/stories';
import type { AutomationJobRow, AutomationRow, AutomationStep, PublishingPlatform } from '@/types/db';

import { readClipsSettings, readStoriesSettings, type ClipsSettings, type StoriesSettings } from './settings';
import { chooseSource } from './sources';

/**
 * ── An organisation's Full StoryX automation, read and saved (ADR-139, ADR-141) ──
 *
 * What the settings window reads (the YouTube channels that can be the source, the accounts a story can go to, the
 * automation as it stands, and its last videos with the step each is at) and the one way it is saved. Turning it on
 * takes the person's statement that the channel's videos are theirs to reuse, kept with who said it, when, and the
 * version of the words they read (ADR-114 #7, PRD-31 answer 6); it is asked once per source, never per video, since
 * nothing waits for a person in full automation. While the automatic way is not built (ADR-173) none is turned on, and
 * one that is on can always be turned off. Scoped by the organisation it is handed, after the action's own capability
 * check.
 */

/** The version of the statement a person reads before turning an automation on; a new wording is a new version. */
export const AUTOMATION_RIGHTS_VERSION = '2026-11-28';
/** The most recent videos the Automation tab shows with the step each is at. */
const RECENT_JOBS = 20;

const CLIPS_TEMPLATE = 'content-repost';

/**
 * A connected YouTube channel full automation can watch, as a page names it: its name and handle, where its picture is
 * read on this origin, and its own page on YouTube (`ChannelIdentity` draws it).
 */
export type SourceChoice = {
  readonly id: string;
  readonly name: string;
  readonly handle: string | null;
  readonly picture: string | null;
  readonly link: string | null;
};

/** The organisation's connected YouTube channels: the sources a page offers, in the accounts' order. */
export function sourceChoicesOf(accounts: readonly PublishingAccount[]): SourceChoice[] {
  return accounts
    .filter((account) => account.platform === 'youtube' && account.status === 'connected')
    .map(({ id, name, handle, picture, link }) => ({ id, name, handle, picture, link }));
}
export type StoryAccount = { readonly id: string; readonly platform: (typeof STORY_PLATFORMS)[number]; readonly name: string };
export type RecentVideo = { readonly title: string; readonly step: AutomationStep; readonly why: MessageKey | null; readonly at: string };

export type StoryAutomationView = {
  readonly sources: readonly SourceChoice[];
  readonly accounts: readonly StoryAccount[];
  readonly automation: {
    readonly enabled: boolean;
    readonly sourceAccountId: string | null;
    readonly settings: StoriesSettings | null;
    readonly rightsAt: string | null;
  } | null;
  readonly recent: readonly RecentVideo[];
};

export type SaveInput = {
  readonly installId: string;
  readonly accountId: string;
  readonly settings: StoriesSettings;
  readonly enabled: boolean;
  /** the person's statement, asked when the automation is turned on from off */
  readonly rights: boolean;
};

const isStoryPlatform = (platform: string): platform is StoryAccount['platform'] => (STORY_PLATFORMS as readonly string[]).includes(platform);

/** What the window reads for an install of the clips template. */
export async function readStoryAutomation(orgId: string, installId: string): Promise<StoryAutomationView | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const sources = sourceChoicesOf(accounts);
  const storyAccounts = accounts
    .filter((account) => account.status === 'connected')
    .flatMap((account) => (isStoryPlatform(account.platform) ? [{ id: account.id, platform: account.platform, name: account.name }] : []));

  const row = await automationOf(orgId, installId);
  if (row !== null && isFailure(row)) return row;
  if (row === null) return { sources, accounts: storyAccounts, automation: null, recent: [] };
  const sourceAccountId = await sourceAccountOf(orgId, row.source_id);
  const recent = await recentVideos(orgId, row.id);
  return {
    sources,
    accounts: storyAccounts,
    automation: { enabled: row.enabled, sourceAccountId, settings: readStoriesSettings(row.settings), rightsAt: row.rights_at },
    recent,
  };
}

/**
 * Save the automation of an install: its source, its settings, and whether it is on. Turning it on from off is refused
 * while the automatic way is not built (`automaticOpen`, ADR-173); otherwise it takes the statement and starts the
 * watch from now. Turning a saved one off stops new videos (a video already started finishes) and does only that: what
 * else the save carries is not written. A save of one that is already on never writes whether it is on, so a turn-off
 * that lands meanwhile stays.
 */
export async function saveStoryAutomation(orgId: string, userId: string, input: SaveInput): Promise<true | Failure> {
  const install = await activeInstall(orgId, input.installId);
  if (isFailure(install)) return install;
  const existing = await automationOf(orgId, install.id);
  if (existing !== null && isFailure(existing)) return existing;
  if (existing && !input.enabled) return switchOff(orgId, existing.id);
  const turningOn = input.enabled && !existing?.enabled;
  if (turningOn && !automaticOpen()) return fail('auto.err.notOpen');

  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const own = new Set(accounts.filter((account) => isStoryPlatform(account.platform)).map((account) => account.id));
  const destinations = input.settings.destinations.filter((id) => own.has(id));
  if (input.enabled && destinations.length === 0) return fail('auto.err.noDestinations');

  const source = await chooseSource(orgId, input.accountId);
  if (isFailure(source)) return source;
  if (turningOn && input.rights !== true) return fail('auto.err.rights');

  const now = new Date().toISOString();
  const values = {
    source_id: source.sourceId,
    settings: { ...input.settings, destinations },
    // `enabled` is written only when this save turns it on: a turn-off that lands while YouTube answers stays
    ...(turningOn ? { enabled: true, rights_by: userId, rights_at: now, rights_version: AUTOMATION_RIGHTS_VERSION, enabled_at: now } : {}),
  };
  const admin = createSupabaseAdminClient();
  if (existing) {
    const { error } = await admin.from('automations').update(values).eq('org_id', orgId).eq('id', existing.id);
    return error ? saveFailed(error) : true;
  }
  const { error } = await admin
    .from('automations')
    .insert({ id: crypto.randomUUID(), org_id: orgId, install_id: install.id, format: 'stories', created_by: userId, enabled: input.enabled, ...values });
  return error ? saveFailed(error) : true;
}

// ── full automation of clips (ADR-143) ───────────────────────────────────────

/** An account a clip can go to, as the settings window lists it. */
export type ClipAccount = { readonly id: string; readonly platform: PublishingPlatform; readonly name: string };

export type ClipsAutomationView = {
  readonly sources: readonly SourceChoice[];
  readonly accounts: readonly ClipAccount[];
  readonly automation: {
    readonly enabled: boolean;
    readonly sourceAccountId: string | null;
    readonly settings: ClipsSettings | null;
    readonly rightsAt: string | null;
  } | null;
  readonly recent: readonly RecentVideo[];
};

export type ClipsSaveInput = Omit<SaveInput, 'settings'> & { readonly settings: ClipsSettings };

/** What the clips settings window reads for an install of the clips template. */
export async function readClipsAutomation(orgId: string, installId: string): Promise<ClipsAutomationView | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const connected = accounts.filter((account) => account.status === 'connected');
  const sources = sourceChoicesOf(accounts);
  const clipAccounts = connected.map((account) => ({ id: account.id, platform: account.platform, name: account.name }));
  const row = await automationOf(orgId, installId, 'clips');
  if (row !== null && isFailure(row)) return row;
  if (row === null) return { sources, accounts: clipAccounts, automation: null, recent: [] };
  const [sourceAccountId, recent] = await Promise.all([sourceAccountOf(orgId, row.source_id), recentVideos(orgId, row.id)]);
  return {
    sources,
    accounts: clipAccounts,
    automation: { enabled: row.enabled, sourceAccountId, settings: readClipsSettings(row.settings), rightsAt: row.rights_at },
    recent,
  };
}

/**
 * Save the clips automation of an install, as the stories one is saved: its source, its settings (the destinations
 * kept to the organisation's own connected accounts, each Pin's board to a Pinterest account among them), whether it
 * is on, and the statement when it is turned on from off. The same two rules hold: none is turned on while the
 * automatic way is not built, and a saved one is turned off without asking YouTube.
 */
export async function saveClipsAutomation(orgId: string, userId: string, input: ClipsSaveInput): Promise<true | Failure> {
  const install = await activeInstall(orgId, input.installId);
  if (isFailure(install)) return install;
  const existing = await automationOf(orgId, install.id, 'clips');
  if (existing !== null && isFailure(existing)) return existing;
  if (existing && !input.enabled) return switchOff(orgId, existing.id);
  const turningOn = input.enabled && !existing?.enabled;
  if (turningOn && !automaticOpen()) return fail('auto.err.notOpen');

  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const own = new Map(accounts.filter((account) => account.status === 'connected').map((account) => [account.id, account.platform]));
  const destinations = input.settings.destinations.filter((id) => own.has(id));
  if (input.enabled && destinations.length === 0) return fail('auto.err.noClipDestinations');
  const pinterestBoards = Object.fromEntries(
    Object.entries(input.settings.pinterestBoards).filter(([id]) => destinations.includes(id) && own.get(id) === 'pinterest'),
  );

  const source = await chooseSource(orgId, input.accountId);
  if (isFailure(source)) return source;
  if (turningOn && input.rights !== true) return fail('auto.err.rights');

  const now = new Date().toISOString();
  const values = {
    source_id: source.sourceId,
    settings: { ...input.settings, destinations, pinterestBoards },
    // `enabled` only when this save turns it on, as the stories one is written
    ...(turningOn ? { enabled: true, rights_by: userId, rights_at: now, rights_version: AUTOMATION_RIGHTS_VERSION, enabled_at: now } : {}),
  };
  const admin = createSupabaseAdminClient();
  if (existing) {
    const { error } = await admin.from('automations').update(values).eq('org_id', orgId).eq('id', existing.id);
    return error ? saveFailed(error) : true;
  }
  const { error } = await admin
    .from('automations')
    .insert({ id: crypto.randomUUID(), org_id: orgId, install_id: install.id, format: 'clips', created_by: userId, enabled: input.enabled, ...values });
  return error ? saveFailed(error) : true;
}

/**
 * Turn a saved automation off, and nothing else of it. It asks neither YouTube nor the accounts: a sign-in that has
 * ended must never keep an automation on.
 */
async function switchOff(orgId: string, automationId: string): Promise<true | Failure> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from('automations').update({ enabled: false }).eq('org_id', orgId).eq('id', automationId);
  return error ? saveFailed(error) : true;
}

async function activeInstall(orgId: string, installId: string): Promise<{ id: string } | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('workflow_installs')
    .select('id')
    .eq('org_id', orgId)
    .eq('id', installId)
    .eq('template_id', CLIPS_TEMPLATE)
    .eq('status', 'active')
    .maybeSingle();
  if (error) return readFailed('the automation', 'workflow_installs', error);
  return data ? { id: data.id as string } : fail('clips.err.notSetUp');
}

async function automationOf(orgId: string, installId: string, format: AutomationRow['format'] = 'stories'): Promise<AutomationRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('automations').select('*').eq('org_id', orgId).eq('install_id', installId).eq('format', format).maybeSingle();
  if (error) return readFailed('the automation', 'automations', error);
  return (data as AutomationRow | null) ?? null;
}

async function sourceAccountOf(orgId: string, sourceId: string | null): Promise<string | null> {
  if (sourceId === null) return null;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('source_channels').select('account_id').eq('org_id', orgId).eq('id', sourceId).maybeSingle();
  if (error) console.error(`[automation] the source ${sourceId} could not be read: ${error.code ?? ''} ${error.message}`);
  return (data?.account_id as string | undefined) ?? null;
}

/** The automation's last videos, the newest moved first, each with the step it is at and our word for why it stopped. */
async function recentVideos(orgId: string, automationId: string): Promise<RecentVideo[]> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('automation_jobs')
    .select('video_row_id, step, last_error, updated_at')
    .eq('org_id', orgId)
    .eq('automation_id', automationId)
    .order('updated_at', { ascending: false })
    .limit(RECENT_JOBS);
  if (error) {
    console.error(`[automation] the jobs of automation ${automationId} could not be read: ${error.code ?? ''} ${error.message}`);
    return [];
  }
  // an automation's jobs are its loop's, each with its listed video (a pasted link's job belongs to no automation)
  const jobs = ((data ?? []) as Pick<AutomationJobRow, 'video_row_id' | 'step' | 'last_error' | 'updated_at'>[]).flatMap((job) =>
    job.video_row_id === null ? [] : [{ ...job, video_row_id: job.video_row_id }],
  );
  if (jobs.length === 0) return [];
  const { data: videos } = await admin
    .from('channel_videos')
    .select('id, title')
    .eq('org_id', orgId)
    .in('id', jobs.map((job) => job.video_row_id));
  const titles = new Map(((videos ?? []) as { id: string; title: string }[]).map((video) => [video.id, video.title]));
  return jobs.map((job) => ({ title: titles.get(job.video_row_id) ?? '', step: job.step, why: (job.last_error as MessageKey | null) ?? null, at: job.updated_at }));
}
