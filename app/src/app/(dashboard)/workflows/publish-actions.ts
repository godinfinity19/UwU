'use server';

import { z } from 'zod';

import { fail, isFailure, ok, type ActionResult } from '@/lib/action-result';
import { listDrafts, settleDraft } from '@/lib/automation/clip-drafts';
import type { SensitiveTopic } from '@/lib/editor/words';
import { publishLive } from '@/lib/live/publish';
import { CLIP_UPLOADS_AT_ONCE, inLanes } from '@/lib/net/lanes';
import { readLocale } from '@/lib/locale-server';
import type { MessageKey } from '@/lib/messages';
import { imageTypeOf } from '@/lib/publishing/images';
import { FACTS_ACCOUNTS_MAX, type AccountFactsById } from '@/lib/publishing/account-facts';
import { listAccounts, reachAccount, type PublishingAccount } from '@/lib/publishing/accounts';
import { COVER_UPLOAD_MAX_BYTES, FACEBOOK } from '@/lib/publishing/options/limits';
import { publishRequestSchema } from '@/lib/publishing/options/schema';
import type { PublishRequest } from '@/lib/publishing/options/types';
import { advancePublication, cancelPublication as cancelHeld, publishFrom, type Clip, type Covers, type Delivery, type PublishOutcome } from '@/lib/publishing/publisher';
import { rankHandles, type MentionSuggestion } from '@/lib/publishing/mention-handles';
import { publishedTexts } from '@/lib/publishing/mentions';
import { readAccountFacts } from '@/lib/publishing/read-account-facts';
import { listPublications, publicationsInFlight, type Publication } from '@/lib/publishing/publications';
import { askAboutRun } from '@/lib/templates/content-repost/engine';
import { formatOf, readRunRequest } from '@/lib/templates/content-repost/request';

import { engineFailure } from '@/lib/engines/access';
import { session } from '@/lib/org/session';

import { filesRunOf, findClipsRun, openDoor } from './clips-access';

/**
 * ── A clip of a run, published to the organisation's accounts ────────────────
 *
 * The page's doors to `lib/publishing/publisher.ts` (ADR-108, ADR-117, ADR-118): each checks the role first, reads
 * what it was sent with the server's own schema (`publishRequestSchema`) and the covers by their first bytes, and
 * leaves the sending to the publisher, whose channels decide what each platform takes (a Page Reel is 3 to 90
 * seconds, say). What a page reads of a publication is its status, its time, its link, and our word for a failure.
 * Every write that changes how a publication stands is told to the organisation's open pages (`publishLive`), so the
 * Processing page and a clip's card show it without being asked (ADR-122).
 */

export type { PublishOutcome };

/** The most publications advanced in one call: a run makes three clips, and each goes to two accounts. */
const ADVANCE_MAX = 12;

/** A cover the page made, read from the form by its field name: an image by its first bytes, small enough to send. */
async function coverOf(form: FormData | undefined, field: string): Promise<Uint8Array | null | 'refused'> {
  const file = form?.get(field);
  if (file === null || file === undefined) return null;
  if (!(file instanceof Blob) || file.size === 0 || file.size > COVER_UPLOAD_MAX_BYTES) return 'refused';
  const bytes = new Uint8Array(await file.arrayBuffer());
  return imageTypeOf(bytes) ? bytes : 'refused';
}

/**
 * The covers a request came with: the Reel's, each A/B version's, the Pin's, the Instagram Reel's and the YouTube
 * video's (ADR-151). A cover that is not an image refuses the request.
 */
async function coversOf(form: FormData | undefined, versions: number): Promise<Covers | 'refused'> {
  const main = await coverOf(form, 'cover');
  if (main === 'refused') return 'refused';
  const rest: (Uint8Array | null)[] = [];
  for (let i = 1; i <= Math.min(versions, FACEBOOK.abVersionsMax - 1); i++) {
    const cover = await coverOf(form, `cover-${i}`);
    if (cover === 'refused') return 'refused';
    rest.push(cover);
  }
  const [pinterest, instagram, youtube] = [await coverOf(form, 'cover-pinterest'), await coverOf(form, 'cover-instagram'), await coverOf(form, 'cover-youtube')];
  if (pinterest === 'refused' || instagram === 'refused' || youtube === 'refused') return 'refused';
  return { main, versions: rest, pinterest, instagram, youtube };
}

/**
 * One clip of a run, to each account chosen, with each platform's own fields (ADR-117) and one time for all. The
 * covers come as image files in the second argument (`cover`, `cover-1`…), never in the request itself. A request the
 * window opened from a clip's draft names it (`draftId`, ADR-143): once any account takes the clip, the draft is sent.
 * The accounts of one request are uploaded one after another (`CLIP_UPLOADS_AT_ONCE`, ADR-170: side by side, a Worker
 * request cut two of three clips ten seconds in, BUG-60) and answered in the order they were asked for, each with its
 * own row and its own platform, so one that fails never stops the next.
 */
export async function publishClip(request: unknown, covers?: FormData, draftId?: unknown): Promise<ActionResult<{ outcomes: readonly PublishOutcome[] }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const parsed = publishRequestSchema.safeParse(request);
  if (!parsed.success) return fail('err.invalid');
  // every field left after these is a platform's own options, handed to the publisher as they are
  const { runId, clip: n, when, accountIds: chosen, ...platforms } = parsed.data;
  const accountIds = [...new Set(chosen)];
  const images = await coversOf(covers, platforms.facebook?.abTest?.versions.length ?? 0);
  if (images === 'refused') return fail('pub.err.cover');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  // the clip that goes out is the one the page shows: its newest burn of hook lines, or the run's own (BUG-48)
  const files = (await filesRunOf(s, run)).engine_run_id;
  const view = await askAboutRun(opened.door, files);
  if (!view.ok) return engineFailure(view.error);
  const facts = view.value.clips.find((made) => made.n === n);
  if (!facts) return fail('clips.err.notFound');
  // what the run was asked to make decides how its clip goes out: a stories run's as stories alone, a clips run's never
  const asked = readRunRequest(run.request);
  const stories = asked !== null && formatOf(asked) === 'stories';
  // a server older than stories makes clips for a stories run, and says nothing of what it made
  if (stories && view.value.format !== 'stories') return fail('clips.why.bad-format');
  if (stories && !platforms.stories) return fail('pub.err.noOptions');

  const clip: Clip = { door: opened.door, engineRunId: files, n, reportedBytes: facts.bytes, seconds: facts.seconds };
  // a person pressed "Publish" for this clip: nothing here goes alone
  const delivery: Delivery = { runId, when, alone: false, ...platforms, stories: stories ? platforms.stories : null, covers: images };
  const now = Date.now();
  const outcomes = await publishFrom({ orgId: s.orgId, userId: s.userId, connectionId: run.connection_id }, (publish) =>
    inLanes(accountIds, CLIP_UPLOADS_AT_ONCE, async (accountId): Promise<PublishOutcome> => {
      const account = await reachAccount(s.orgId, accountId, now);
      return isFailure(account) ? { accountId, status: 'failed', key: account.key } : publish(account, clip, delivery, now);
    }),
  );
  if (isFailure(outcomes)) return outcomes;
  // the draft it came from leaves the card once the clip went somewhere: a draft no account took still waits
  const fromDraft = z.guid().safeParse(draftId);
  if (fromDraft.success && outcomes.some((outcome) => outcome.status !== 'failed')) {
    const settled = await settleDraft(s.orgId, fromDraft.data, 'sent', new Date(now).toISOString());
    if (settled !== true && settled !== false) console.warn(`[publishing] draft ${fromDraft.data} could not be marked sent: ${settled.key}`);
  }
  // the rows now stand differently: the pages that show them read again
  await publishLive(s.orgId, 'runs');
  return ok({ outcomes });
}

/** The accounts a window asks about in one request: ids, as many as one clip can be sent to. */
const factsRequest = z.array(z.guid()).min(1).max(FACTS_ACCOUNTS_MAX);

/**
 * What the publish window reads of its accounts as it opens, in one request (ADR-155): a TikTok account's settings as
 * they are now (its guidelines ask the post page to read them every time, ADR-118), a Pinterest account's boards
 * (ADR-121), the privacy views a Vimeo account's plan allows (ADR-136), and the categories and languages YouTube
 * offers, named in the reader's language (ADR-153). Each account answers by itself, so one that cannot be read never
 * hides the others. The window asks through `/api/publishing-accounts/facts`: as a server action it held the page's
 * other actions, the publish included, for as long as a platform took to answer (ADR-169).
 */
export async function readWindowFacts(accountIds: unknown): Promise<ActionResult<AccountFactsById>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const asked = factsRequest.safeParse(accountIds);
  if (!asked.success) return fail('err.invalid');
  return ok(await readAccountFacts(s.orgId, [...new Set(asked.data)], await readLocale(), Date.now()));
}

/** A publication waiting for its time, called off (ADR-117): the person who may publish may call it off. */
export async function cancelPublication(publicationId: string): Promise<ActionResult<{ publications: readonly Publication[] }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(publicationId);
  if (!id.success) return fail('err.invalid');
  const answer = await cancelHeld(s.orgId, id.data);
  if (typeof answer === 'string') return fail(answer satisfies MessageKey);
  await publishLive(s.orgId, 'runs');
  const publications = await listPublications(s.orgId, answer.runId);
  return isFailure(publications) ? publications : ok({ publications });
}

/** Moves the run's publications a platform still holds; the page asks through its route while any is (ADR-169). */
export async function advancePublications(runId: string): Promise<ActionResult<{ publications: readonly Publication[] }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('err.invalid');
  const run = await findClipsRun(s, id.data);
  if (isFailure(run)) return run;

  const now = Date.now();
  const inFlight = await publicationsInFlight(s.orgId, run.id, now);
  if (isFailure(inFlight)) return inFlight;
  for (const item of inFlight.slice(0, ADVANCE_MAX)) await advancePublication(s.orgId, item, now);
  if (inFlight.length > 0) await publishLive(s.orgId, 'runs');

  const publications = await listPublications(s.orgId, run.id);
  return isFailure(publications) ? publications : ok({ publications });
}

/**
 * A clip's draft as a page shows it (ADR-143): the request the pipeline prepared, whether the writer wrote all its
 * words, and what its second reader found sensitive, which is why it waits for a person.
 */
export type DraftView = {
  readonly id: string;
  readonly clip: number;
  readonly request: PublishRequest;
  readonly written: boolean;
  readonly sensitive: readonly SensitiveTopic[];
};

export type RunPublishing = {
  readonly accounts: readonly PublishingAccount[];
  readonly publications: readonly Publication[];
  /** the clips' drafts still waiting for a person's go */
  readonly drafts: readonly DraftView[];
};

/** The organisation's accounts, the run's publications and its drafts still waiting, for anyone in it to read. */
export async function readPublishing(runId: string): Promise<ActionResult<RunPublishing>> {
  const s = await session();
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('err.invalid');
  const run = await findClipsRun(s, id.data);
  if (isFailure(run)) return run;
  const [accounts, publications, drafts] = await Promise.all([listAccounts(s.orgId), listPublications(s.orgId, run.id), listDrafts(s.orgId, run.id)]);
  if (isFailure(accounts)) return accounts;
  if (isFailure(publications)) return publications;
  if (isFailure(drafts)) return drafts;
  const waiting = drafts.flatMap((draft) =>
    draft.status === 'ready' && draft.request ? [{ id: draft.id, clip: draft.clip, request: draft.request, written: draft.written, sensitive: draft.sensitive }] : [],
  );
  return ok({ accounts, publications, drafts: waiting });
}

/**
 * A clip's draft set aside (ADR-143): it leaves the clip's card, its words dropped with it. A draft already sent or set
 * aside stays as it is. `publishing.post`, as sending it would ask.
 */
export async function setAsideDraft(draftId: unknown): Promise<ActionResult<{ readonly setAside: boolean }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(draftId);
  if (!id.success) return fail('err.invalid');
  const moved = await settleDraft(s.orgId, id.data, 'discarded', new Date().toISOString());
  if (moved !== true && moved !== false) return moved;
  await publishLive(s.orgId, 'runs');
  return ok({ setAside: moved });
}

/**
 * The organisation's accounts on their own, for the page a run starts from and its "Customise" (ADR-114 #9): the accounts a
 * run's clips can be meant for are chosen before the run exists. For anyone in the organisation, as the
 * accounts are on the Publishing page; an account is its name and state, never its token (`listAccounts`).
 */
export async function readDestinations(): Promise<ActionResult<{ accounts: readonly PublishingAccount[] }>> {
  const s = await session();
  if (isFailure(s)) return s;
  const accounts = await listAccounts(s.orgId);
  return isFailure(accounts) ? accounts : ok({ accounts });
}

/**
 * The accounts a caption may mention when "@" is typed (ADR-124): the organisation's own connected accounts and the
 * handles its publications mentioned before, most used first. For anyone who can open the publish window; a handle
 * is text the workspace already wrote, never anything read from a platform.
 */
export async function readMentions(): Promise<ActionResult<{ suggestions: readonly MentionSuggestion[] }>> {
  const s = await session();
  if (isFailure(s)) return s;
  const [accounts, texts] = await Promise.all([listAccounts(s.orgId), publishedTexts(s.orgId)]);
  if (isFailure(accounts)) return accounts;
  if (isFailure(texts)) return texts;
  const own = accounts.flatMap((account) => (account.handle ? [account.handle] : []));
  return ok({ suggestions: rankHandles(texts, own) });
}
