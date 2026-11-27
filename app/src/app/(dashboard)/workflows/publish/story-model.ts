import type { MessageKey, Params } from '@/lib/messages';
import { fitsStory, scheduleProblem } from '@/lib/publishing/options/compose';
import type { PublishRequest, PublishWhen, StoryDelivery, StoryOptions } from '@/lib/publishing/options/types';
import { STORY_PLATFORMS } from '@/lib/templates/content-repost/stories';
import type { PublishingPlatform } from '@/types/db';

import { whenOf, type DraftAccount, type WhenDraft } from './draft';

/**
 * ── A stories run's clips, as the window publishes them (StoryX, ADR-141) ────
 *
 * Pure and client-safe. A story goes to a Facebook Page or an Instagram account alone, takes no words, and carries one
 * choice per platform: whether it says it was made with AI. Several stories go out on a timeline (ADR-141 #5, the first
 * of ADR-139's two ways): the first now or at a time chosen, each after it a gap later, an hour unless changed, typed as
 * hours and minutes or picked as days. The gap is fifteen minutes at the least: the server takes a time ten minutes
 * ahead at the soonest, and a story is up within minutes, so each is up before the next leaves and a passage's parts
 * land in their order. One story alone is the second way, its time chosen by hand.
 */

/** The gap between two stories unless changed (the owner's hour), the least it may be, and the days its list offers. */
export const STORY_GAP = { defaultMinutes: 60, minMinutes: 15, daysMax: 31 } as const;

/** The gap as the person sets it: hours and minutes as the fields hold them, or a number of days picked (ADR-139 #1). */
export type GapDraft = { readonly mode: 'time'; readonly hours: string; readonly minutes: string } | { readonly mode: 'days'; readonly days: number };

export const DEFAULT_GAP: GapDraft = { mode: 'time', hours: String(STORY_GAP.defaultMinutes / 60), minutes: '0' };

/** When a window's stories go out: the first, and the gap between each and the next. */
export type StoryWhen = { readonly start: WhenDraft; readonly gap: GapDraft };

/** What a window of stories sends: the accounts turned on, and each platform's one choice. */
export type StoryDraft = { readonly chosen: readonly string[]; readonly facebook: StoryOptions; readonly instagram: StoryOptions };

/** A story that says nothing of AI until the person says it was made with it. */
export function defaultStory(): StoryOptions {
  return { aiLabel: false };
}

const MINUTE_MS = 60_000;
const MINUTES_PER_DAY = 24 * 60;

type StoryPlatform = (typeof STORY_PLATFORMS)[number];

/** Whether a platform publishes stories: the story channels' own (`lib/publishing/channels/stories.ts`). */
export function isStoryPlatform(platform: PublishingPlatform): platform is StoryPlatform {
  return (STORY_PLATFORMS as readonly PublishingPlatform[]).includes(platform);
}

/**
 * The accounts a story can go to: the Facebook Pages and the Instagram accounts, each held, with why, when the story's
 * length is not one a story takes. A Reel's own length rule is let go: a story has its own.
 */
export function storyAccountsOf(accounts: readonly DraftAccount[], seconds: number | null): DraftAccount[] {
  const blocked: MessageKey | null = fitsStory(seconds) ? null : 'pub.err.storyLength';
  return accounts.filter((account) => isStoryPlatform(account.platform)).map((account) => ({ ...account, blocked }));
}

/** The stories that go out together, in their order, and by number the ones whose length a story cannot be. */
export function storiesToSend(stories: readonly { readonly n: number; readonly seconds: number | null }[]): { going: number[]; left: number[] } {
  const ordered = [...stories].sort((a, b) => a.n - b.n);
  return {
    going: ordered.filter((story) => fitsStory(story.seconds)).map((story) => story.n),
    left: ordered.filter((story) => !fitsStory(story.seconds)).map((story) => story.n),
  };
}

/** Arabic-Indic and Eastern Arabic-Indic digits, as an Arabic keyboard types them, read as the Latin ones. */
function latinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 0xf));
}

/** A field's whole number, an empty field as none; null for anything else. */
function wholeOf(field: string): number | null {
  const text = latinDigits(field.trim());
  if (text === '') return 0;
  return /^\d{1,4}$/.test(text) ? Number(text) : null;
}

/** The gap in minutes, or null when it cannot be read as one (minutes past 59 among them). */
export function gapMinutesOf(gap: GapDraft): number | null {
  if (gap.mode === 'days') return Number.isInteger(gap.days) && gap.days >= 1 && gap.days <= STORY_GAP.daysMax ? gap.days * MINUTES_PER_DAY : null;
  const hours = wholeOf(gap.hours);
  const minutes = wholeOf(gap.minutes);
  if (hours === null || minutes === null || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** One story's place on the timeline: its number, when it goes, and that instant. */
export type Slot = { readonly n: number; readonly when: PublishWhen; readonly atMs: number };

export type Timed = { readonly ok: true; readonly slots: readonly Slot[] } | { readonly ok: false; readonly key: MessageKey; readonly params?: Params };

const nextMinute = (ms: number): number => Math.ceil(ms / MINUTE_MS) * MINUTE_MS;

/**
 * When each story goes out, in the order given: the first now or at its time, each after it the gap later; or what
 * keeps the timeline from holding, in the window's words. A timeline that starts now puts the stories after the first
 * on whole minutes, so the time shown is the time sent. One story has no gap to keep.
 */
export function timelineOf(stories: readonly number[], plan: StoryWhen, nowMs: number): Timed {
  const first = whenOf(plan.start, nowMs);
  if (typeof first === 'string') return { ok: false, key: first };
  let gapMs = 0;
  if (stories.length > 1) {
    const minutes = gapMinutesOf(plan.gap);
    if (minutes === null) return { ok: false, key: 'pub.story.gapInvalid' };
    if (minutes < STORY_GAP.minMinutes) return { ok: false, key: 'pub.story.gapShort', params: { n: STORY_GAP.minMinutes } };
    gapMs = minutes * MINUTE_MS;
  }
  const startMs = first.mode === 'now' ? nowMs : Date.parse(first.at);
  const slots: Slot[] = [];
  for (const [index, n] of stories.entries()) {
    if (index === 0) {
      slots.push({ n, when: first, atMs: startMs });
      continue;
    }
    const atMs = first.mode === 'now' ? nextMinute(startMs + index * gapMs) : startMs + index * gapMs;
    if (scheduleProblem(atMs, nowMs) === 'tooFar') return { ok: false, key: 'pub.story.tooFar' };
    slots.push({ n, when: { mode: 'schedule', at: new Date(atMs).toISOString() }, atMs });
  }
  return { ok: true, slots };
}

export type StoryRequests =
  | { readonly ok: true; readonly requests: readonly { readonly n: number; readonly request: PublishRequest }[] }
  | { readonly ok: false; readonly key: MessageKey; readonly params?: Params };

/** What a clip's request carries for each platform, of which a story's carries none: it goes with its own choices. */
const NO_POST = { facebook: null, instagram: null, youtube: null, tiktok: null, snapchat: null, x: null, pinterest: null, vimeo: null } as const;

/**
 * One request for each story, in the timeline's order, to every account turned on that takes a story and is not held,
 * with each platform's choice only where an account of it is on; or why none is sent. The server reads each again.
 */
export function buildStoryRequests(
  draft: StoryDraft,
  plan: StoryWhen,
  context: { readonly runId: string; readonly stories: readonly number[]; readonly accounts: readonly DraftAccount[]; readonly nowMs: number },
): StoryRequests {
  const usable = new Map(context.accounts.filter((account) => !account.blocked && isStoryPlatform(account.platform)).map((account) => [account.id, account]));
  const accountIds = [...new Set(draft.chosen)].filter((id) => usable.has(id));
  if (accountIds.length === 0) return { ok: false, key: 'pub.window.none' };
  const timed = timelineOf(context.stories, plan, context.nowMs);
  if (!timed.ok) return timed;
  const on = new Set(accountIds.map((id) => usable.get(id)?.platform));
  const stories: StoryDelivery = { facebook: on.has('facebook') ? draft.facebook : null, instagram: on.has('instagram') ? draft.instagram : null };
  return {
    ok: true,
    requests: timed.slots.map((slot) => ({ n: slot.n, request: { runId: context.runId, clip: slot.n, accountIds, when: slot.when, ...NO_POST, stories } })),
  };
}
