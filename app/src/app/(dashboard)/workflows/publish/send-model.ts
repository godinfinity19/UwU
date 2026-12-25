import { fail, type ActionResult, type Failure } from '@/lib/action-result';
import type { MessageKey, Params } from '@/lib/messages';
import type { PublishRequest, StoryDelivery } from '@/lib/publishing/options/types';
import type { PublicationStatus, PublishingPlatform } from '@/types/db';

import { CLIP_UPLOADS_AT_ONCE } from '@/lib/net/lanes';
import { isFromEarlierBuild } from '@/lib/stale-build';

import type { DraftAccount } from '@/lib/publishing/draft';
import { isMoving } from './publication-words';

/**
 * ── A clip sent to its accounts, one at a time (ADR-122, ADR-170) ──
 *
 * The window sends its accounts one request each, in the order they were chosen, because the server uploads one clip
 * at a time (BUG-60); how far the sending is is shown as it is: the share of accounts that have answered, never a
 * guess. Each request carries its accounts' platforms' words and nobody else's. How one account ended is its platform's answer, a
 * refusal of the request itself, or no answer at all; how the whole sending went is read from them. Pure and
 * client-safe.
 */

/** How one account's request ended. */
export type Sent =
  | { readonly kind: 'answered'; readonly status: PublicationStatus; readonly key: MessageKey | null }
  | { readonly kind: 'refused'; readonly key: MessageKey; readonly params?: Params }
  /** the network: nothing was said, and the clip may or may not have gone (a deploy in between is a refusal, `unansweredAnswer`) */
  | { readonly kind: 'silent' };

/** What the publish action answered for one request: each account's outcome, or a refusal of the request itself. */
export type PublishAnswer = ActionResult<{ readonly outcomes: readonly { readonly accountId: string; readonly status: PublicationStatus; readonly key: MessageKey | null }[] }>;

/** How one account's request ended, from the action's answer: none at all (null), a refusal, or its platform's word. */
export function sentOf(answer: PublishAnswer | null, accountId: string): Sent {
  if (answer === null) return { kind: 'silent' };
  if (!answer.ok) return { kind: 'refused', key: answer.key, params: answer.params };
  const outcome = answer.value.outcomes.find((candidate) => candidate.accountId === accountId);
  return outcome ? { kind: 'answered', status: outcome.status, key: outcome.key } : { kind: 'silent' };
}

/** Up or kept as asked; still held by its platform; not taken; or taken with something to look at. */
export type Verdict = 'done' | 'moving' | 'failed' | 'attention';

export function verdictOf(sent: Sent): Verdict {
  if (sent.kind !== 'answered' || sent.status === 'failed') return 'failed';
  // a note beside a publication that went: something for the person to look at
  if (sent.key !== null) return 'attention';
  return isMoving(sent.status) ? 'moving' : 'done';
}

/** How the whole sending went: every account took the clip, some need a look, or none took it. */
export type Overall = 'ok' | 'review' | 'failed';

export function overallOf(all: readonly Sent[]): Overall {
  const verdicts = all.map(verdictOf);
  if (verdicts.every((verdict) => verdict === 'failed')) return 'failed';
  return verdicts.some((verdict) => verdict === 'failed' || verdict === 'attention') ? 'review' : 'ok';
}

/** How far the sending is: the share of accounts that have answered. */
export function progressOf(answered: number, total: number): number {
  return total <= 0 ? 0 : Math.min(1, Math.max(0, answered / total));
}

/** Runs work one press at a time. */
export type PressGate = { readonly run: (work: () => Promise<void>) => Promise<void> };

/**
 * A press that comes while the one before it is still at work is ignored, so two quick presses never send a clip
 * twice. The window's own state cannot say this: it is written only after the cover's frame has been drawn, and a
 * second press arrives before that. The gate shuts as the work starts and opens when it ends, however it ended;
 * work that failed still fails for whoever started it.
 */
export function pressGate(): PressGate {
  let busy = false;
  return {
    run: async (work) => {
      if (busy) return;
      busy = true;
      try {
        await work();
      } finally {
        busy = false;
      }
    },
  };
}

/**
 * The pauses before a request that got no answer at all is sent again: twice, a moment and then a few seconds later,
 * which outlasts a network that changed or a laptop waking, and never a person's patience (ADR-169).
 */
export const RESEND_WAITS_MS: readonly number[] = [1_500, 4_000];

/** A try that got no answer: how long it took to fail, and what the browser threw. */
export type FailedTry = { readonly afterMs: number; readonly error: unknown };

/**
 * A request sent until something answers it (ISSUES `BUG-59`): one that got no answer at all (the network dropped
 * it, or it never left) is sent again after each pause, since the server takes a clip once per account
 * (`claimPublication`) and answers a repeat it already took "already there". An answer, a refusal included, is never
 * sent again. Null when no try was answered; every try that failed is kept, to be told.
 */
export async function sendUntilAnswered<T>(
  send: () => Promise<T>,
  {
    waits = RESEND_WAITS_MS,
    pause,
    now,
    mayRetry = () => true,
  }: {
    readonly waits?: readonly number[];
    readonly pause: (ms: number) => Promise<void>;
    readonly now: () => number;
    /** false for a failure a second try cannot cure: a page from an earlier build, which waits for a reload */
    readonly mayRetry?: (error: unknown) => boolean;
  },
): Promise<{ readonly answer: T | null; readonly failed: readonly FailedTry[] }> {
  const failed: FailedTry[] = [];
  for (let tried = 0; ; tried += 1) {
    const began = now();
    try {
      return { answer: await send(), failed };
    } catch (error) {
      failed.push({ afterMs: now() - began, error });
      const wait = waits[tried];
      if (wait === undefined || !mayRetry(error)) return { answer: null, failed };
      await pause(wait);
    }
  }
}

/**
 * What a request no try answered leaves its accounts, judged by its last try (BUG-59): nothing to go on after the
 * network (null: each account says to look before sending again), or, when the page is from an earlier build, the
 * refusal that says so. Such a request never reached code that knows it, so nothing was sent and only a reload cures it.
 */
export function unansweredAnswer(failed: readonly FailedTry[]): Failure | null {
  const last = failed.at(-1);
  return last !== undefined && isFromEarlierBuild(last.error) ? fail('err.stale.body') : null;
}

const NOBODY = { facebook: null, instagram: null, youtube: null, tiktok: null, snapchat: null, x: null, pinterest: null, vimeo: null } as const;

/** Each platform's own part of a request, for the accounts one request goes to, typed over every platform kept. */
const OWN: { readonly [P in PublishingPlatform]: (request: PublishRequest, accountIds: readonly string[]) => Partial<PublishRequest> } = {
  facebook: (request) => ({ facebook: request.facebook }),
  instagram: (request) => ({ instagram: request.instagram }),
  youtube: (request) => ({ youtube: request.youtube }),
  tiktok: (request) => ({ tiktok: request.tiktok }),
  snapchat: (request) => ({ snapchat: request.snapchat }),
  x: (request) => ({ x: request.x }),
  // a Pinterest account is sent its own board, and no other account's
  pinterest: (request, accountIds) => {
    if (!request.pinterest) return { pinterest: null };
    const boards = Object.fromEntries(Object.entries(request.pinterest.boards).filter(([accountId]) => accountIds.includes(accountId)));
    return { pinterest: { ...request.pinterest, boards } };
  },
  vimeo: (request) => ({ vimeo: request.vimeo }),
};

/** A story's choices as the accounts of one request are sent them (StoryX): their platforms', and null for the other. */
function ownStories(stories: StoryDelivery, platforms: ReadonlySet<PublishingPlatform>): StoryDelivery {
  return { facebook: platforms.has('facebook') ? stories.facebook : null, instagram: platforms.has('instagram') ? stories.instagram : null };
}

/** The request for some of a clip's accounts: their platforms' words and choices, and nobody else's. */
function forAccounts(request: PublishRequest, accounts: readonly DraftAccount[]): PublishRequest {
  const accountIds = accounts.map((account) => account.id);
  const platforms = new Set(accounts.map((account) => account.platform));
  const own = [...platforms].reduce<Partial<PublishRequest>>((sum, platform) => ({ ...sum, ...OWN[platform](request, accountIds) }), {});
  const story = request.stories ? { stories: ownStories(request.stories, platforms) } : {};
  return { ...request, ...NOBODY, ...own, ...story, accountIds };
}

/** One request the window sends, and the accounts it goes to: the server uploads them one after another. */
export type Send = { readonly accounts: readonly DraftAccount[]; readonly request: PublishRequest };

/**
 * How the window sends one clip: its accounts in requests of up to `width`, as many as the server uploads at a time
 * (`CLIP_UPLOADS_AT_ONCE`: one, ADR-170), in the order they were chosen, each request carrying its accounts' platforms
 * only. A wider request (proposal 6) also takes no account whose platform would make its covers too heavy for one
 * request (`fits`, the window's own count); an account that does not fit even alone still goes, alone, as it always
 * did. An account the window does not know is left out.
 */
export function inSends(
  request: PublishRequest,
  accounts: readonly DraftAccount[],
  { width = CLIP_UPLOADS_AT_ONCE, fits = () => true }: { readonly width?: number; readonly fits?: (platforms: ReadonlySet<PublishingPlatform>) => boolean } = {},
): Send[] {
  const known = request.accountIds.flatMap((accountId) => accounts.find((candidate) => candidate.id === accountId) ?? []);
  const groups: DraftAccount[][] = [];
  for (const account of known) {
    const last = groups.at(-1);
    const joined = last ? new Set([...last, account].map((member) => member.platform)) : null;
    if (last && joined && last.length < Math.max(1, width) && fits(joined)) last.push(account);
    else groups.push([account]);
  }
  return groups.map((group) => ({ accounts: group, request: forAccounts(request, group) }));
}

/**
 * The accounts as the window stands them side by side: an account linked to another that is there (an Instagram
 * account and its Page, one sign-in) stands with it, the one it is linked to first; every other stands alone. A
 * group takes the place of whichever of its members came first.
 */
export function groupedAccounts<A extends Pick<DraftAccount, 'id' | 'pairedWith'>>(accounts: readonly A[]): A[][] {
  const present = new Set(accounts.map((account) => account.id));
  const groups = new Map<string, A[]>();
  for (const account of accounts) {
    const lead = account.pairedWith && present.has(account.pairedWith) ? account.pairedWith : account.id;
    const group = groups.get(lead) ?? [];
    if (account.id === lead) group.unshift(account);
    else group.push(account);
    groups.set(lead, group);
  }
  return [...groups.values()];
}
