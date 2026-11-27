import type { ActionResult } from '@/lib/action-result';
import type { MessageKey, Params } from '@/lib/messages';
import type { PublishRequest, StoryDelivery } from '@/lib/publishing/options/types';
import type { PublicationStatus, PublishingPlatform } from '@/types/db';

import type { DraftAccount } from './draft';
import { isMoving } from './publication-words';

/**
 * ── A clip sent to its accounts, one at a time (the owner's word of 2026-11-18, ADR-122) ──
 *
 * The window sends one request for each account, in the order they were chosen, so each account answers on its own
 * and how far the sending is can be shown as it is: the share of accounts that have answered, never a guess. Each
 * request carries its own platform's words and nobody else's. How one account ended is its platform's answer, a
 * refusal of the request itself, or no answer at all; how the whole sending went is read from them. Pure and
 * client-safe.
 */

/** How one account's request ended. */
export type Sent =
  | { readonly kind: 'answered'; readonly status: PublicationStatus; readonly key: MessageKey | null }
  | { readonly kind: 'refused'; readonly key: MessageKey; readonly params?: Params }
  /** the network, or a deploy in between: nothing was said, and the clip may or may not have gone */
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

const NOBODY = { facebook: null, instagram: null, youtube: null, tiktok: null, snapchat: null, x: null, pinterest: null, vimeo: null } as const;

/** Each platform's own part of a request, typed over every platform an account can be kept for. */
const OWN: { readonly [P in PublishingPlatform]: (request: PublishRequest, accountId: string) => Partial<PublishRequest> } = {
  facebook: (request) => ({ facebook: request.facebook }),
  instagram: (request) => ({ instagram: request.instagram }),
  youtube: (request) => ({ youtube: request.youtube }),
  tiktok: (request) => ({ tiktok: request.tiktok }),
  snapchat: (request) => ({ snapchat: request.snapchat }),
  x: (request) => ({ x: request.x }),
  // a Pinterest account is sent its own board alone
  pinterest: (request, accountId) => {
    const board = request.pinterest?.boards[accountId];
    return { pinterest: request.pinterest ? { ...request.pinterest, boards: board ? { [accountId]: board } : {} } : null };
  },
  vimeo: (request) => ({ vimeo: request.vimeo }),
};

export type AccountRequest = { readonly accountId: string; readonly platform: PublishingPlatform; readonly request: PublishRequest };

/** A story's choices as one account is sent them (StoryX): its own platform's, and null for the other. */
function ownStory(stories: StoryDelivery, platform: PublishingPlatform): StoryDelivery {
  return { facebook: platform === 'facebook' ? stories.facebook : null, instagram: platform === 'instagram' ? stories.instagram : null };
}

/** One request for each account of `request`, in its order; an account the window does not know is left out. */
export function perAccount(request: PublishRequest, accounts: readonly DraftAccount[]): AccountRequest[] {
  return request.accountIds.flatMap((accountId) => {
    const account = accounts.find((candidate) => candidate.id === accountId);
    if (!account) return [];
    const story = request.stories ? { stories: ownStory(request.stories, account.platform) } : {};
    return [{ accountId, platform: account.platform, request: { ...request, ...NOBODY, ...OWN[account.platform](request, accountId), ...story, accountIds: [accountId] } }];
  });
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
