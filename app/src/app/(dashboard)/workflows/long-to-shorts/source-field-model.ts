import { fail, isFailure, type ActionResult, type Failure } from '@/lib/action-result';
import type { MessageKey, Params } from '@/lib/messages';
import { isFromEarlierBuild } from '@/lib/stale-build';
import { addLineKey } from '@/lib/templates/content-repost/automatic';
import { doorState, type DoorId } from '@/lib/templates/content-repost/doors';
import { REFUSAL_WORDS, type ChosenVideo, type FileFacts, type FindAnswer, type FindCursor, type FoundVideo, type NamedVideo, type PickedVideo } from '@/lib/templates/content-repost/find';
import type { RunFormat } from '@/lib/templates/content-repost/stories';

import { readDurationMs } from './file-length';

/**
 * ── What the one field holds (`source-field.tsx`) ───────────────────────────
 *
 * The field takes a file, asks which video of the owner's channel it is, and reports when there is one to start on. A
 * video may also be named first, by its link or on the channel's list: it is then `chosen`, waiting for its file, or
 * `picked`, where Google may hand the file over. Either way a file brought is held to it and carries it as `chosen`, so
 * a file that is not it, or is put down, leaves the video where it was. These are the field's states and rules, kept
 * apart from the component so each is tested alone. Client-safe.
 */

export type FieldState =
  | { readonly kind: 'idle' }
  /** a link was given, and whose video it names is being asked (`named-video.ts`) */
  | { readonly kind: 'reading'; readonly link: string }
  /** named, and waiting for its file: `failure` says why the last file brought was not it */
  | { readonly kind: 'chosen'; readonly video: ChosenVideo; readonly failure: Failure | null }
  /** a file whose video is being looked for, on the channel or, where one is `chosen`, held to that one alone */
  | { readonly kind: 'looking'; readonly name: string; readonly chosen?: NamedVideo }
  | { readonly kind: 'found'; readonly file: File; readonly facts: FileFacts; readonly video: FoundVideo; readonly chosen?: NamedVideo }
  /** named, and needing no file: Google hands it over (ADR-215, ADR-253). `failure` as a chosen one's */
  | { readonly kind: 'picked'; readonly video: PickedVideo; readonly failure: Failure | null }
  /** a file or a link that was not taken; the link stays in the text, to be mended or replaced */
  | { readonly kind: 'refused'; readonly failure: Failure; readonly link?: string }
  | { readonly kind: 'sample' };

export const IDLE: FieldState = { kind: 'idle' };
export const SAMPLE_STATE: FieldState = { kind: 'sample' };

/** What the page is told there is to start on. */
export type FieldReady =
  | { readonly kind: 'file'; readonly file: File; readonly facts: FileFacts; readonly video: FoundVideo }
  | { readonly kind: 'picked'; readonly video: PickedVideo }
  | { readonly kind: 'sample' };

export function readyOf(state: FieldState): FieldReady | null {
  if (state.kind === 'found') return { kind: 'file', file: state.file, facts: state.facts, video: state.video };
  if (state.kind === 'picked') return { kind: 'picked', video: state.video };
  return state.kind === 'sample' ? { kind: 'sample' } : null;
}

/** The way a field that holds something holds it by: all but a pick are the upload's, a video that waits for its file too. */
export function wayOf(state: FieldState): DoorId | null {
  if (state.kind === 'idle') return null;
  return state.kind === 'picked' ? 'automatic' : 'upload';
}

/** The video a file brought now is held to; null where a file is looked for on the whole channel. */
export function chosenOf(state: FieldState): NamedVideo | null {
  if (state.kind === 'chosen' || state.kind === 'picked') return state.video;
  return state.kind === 'looking' || state.kind === 'found' ? (state.chosen ?? null) : null;
}

/**
 * What the page keeps while the field is away with its tab: a video named, which costs an ask to name again. A file is
 * not kept: the browser hands it over once.
 */
export type KeptState = Extract<FieldState, { kind: 'picked' | 'chosen' }>;

/** What the field holds once a video is named, however it was: ready where Google hands its file over, else waiting for it. */
export function whenNamed(video: NamedVideo, failure: Failure | null = null): KeptState {
  return 'rowId' in video ? { kind: 'picked', video, failure } : { kind: 'chosen', video, failure };
}

/** What the field holds once what it holds is put down: the file goes before the video it was held to. */
export function letGo(state: FieldState): FieldState {
  const chosen = state.kind === 'chosen' || state.kind === 'picked' ? null : chosenOf(state);
  return chosen ? whenNamed(chosen) : IDLE;
}

export function keptOf(state: FieldState): KeptState | null {
  const chosen = chosenOf(state);
  return chosen ? whenNamed(chosen) : null;
}

/** A video its person pressed "Use" on in the channel's list: it waits for its file, unless Google hands that over (ADR-215). */
export function takenFromList(listed: PickedVideo, handedOver: boolean): KeptState {
  const { rowId: _rowId, ...video } = listed;
  return whenNamed(handedOver ? listed : video);
}

/** The link the field's text holds as it opens on a state. */
export const draftOf = (state: FieldState | undefined): string => (state && 'link' in state ? (state.link ?? '') : '');

/** Whether there is something to start on. */
export const isSettled = (state: FieldState): boolean => readyOf(state) !== null;

/** The sample follows its prop: in when it arrives and no file is held, out when it goes. A chosen file stays. */
export function afterSample(state: FieldState, hasSample: boolean): FieldState {
  if (hasSample && (state.kind === 'idle' || state.kind === 'refused')) return SAMPLE_STATE;
  if (!hasSample && state.kind === 'sample') return IDLE;
  return state;
}

/**
 * Whether the field takes a file as it stands on `way`: that of a video already named, or by a built way, and never by
 * the channel way alone, which is a pick from a list.
 */
export function takesFile(state: FieldState, way: DoorId): boolean {
  return chosenOf(state) !== null || (way !== 'automatic' && doorState(way) === 'built');
}

/* ── the search ──────────────────────────────────────────────────────────── */

export const BUSY_WAIT_MS = 1000;
/** Busy answers in a row before the search gives up. */
export const BUSY_IN_A_ROW = 30;
/** Requests in all before the search gives up. */
export const MOST_CALLS = 500;

/** Where every search starts: the first channel, the top of its list, nothing carried. */
export const FIRST_CURSOR: FindCursor = { channel: 0, after: null, studio: [], length: false };

export type Find = (facts: FileFacts, cursor: FindCursor) => Promise<ActionResult<FindAnswer>>;

/** A search that got no answer: counts only, never a word of the file or of a video. */
export type SearchTrouble = { readonly why: 'thrown' | 'busy' | 'endless'; readonly asked: number };

export type SearchControl = {
  readonly signal: AbortSignal;
  readonly sleep: (ms: number) => Promise<void>;
  /** told once when the search ends with no answer: worth telling whoever watches the product (`reportTrouble`) */
  readonly troubled?: (error: unknown, facts: SearchTrouble) => void;
};

const refused = (failure: Failure): FieldState => ({ kind: 'refused', failure });

/** What is said of an ask nothing answered. Only a reload cures a page from an earlier build. */
export const unansweredWords = (error: unknown): Failure => fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'clips.err.engine');

/**
 * Looks for the video a file is, a request at a time, until it is found or refused. A request nothing answered ends it
 * too, or the field would look for ever.
 *
 * @returns what the field holds now, or null when the search was aborted and nothing is to change
 */
export async function searchFor(file: File, find: Find, { signal, sleep, troubled }: SearchControl): Promise<FieldState | null> {
  const facts: FileFacts = { name: file.name, sizeBytes: file.size, durationMs: await readDurationMs(file) };
  const unanswered = (error: unknown, trouble: SearchTrouble): FieldState => {
    troubled?.(error, trouble);
    return refused(unansweredWords(error));
  };
  let cursor = FIRST_CURSOR;
  let busy = 0;
  for (let asked = 1; asked <= MOST_CALLS && !signal.aborted; asked += 1) {
    let answer: ActionResult<FindAnswer>;
    try {
      answer = await find(facts, cursor);
    } catch (error) {
      return signal.aborted ? null : unanswered(error, { why: 'thrown', asked });
    }
    if (signal.aborted) return null;
    if (isFailure(answer)) return refused(answer);
    const found = answer.value;
    if (found.state === 'found') return { kind: 'found', file, facts, video: found.video };
    if (found.state === 'refused') return refused(fail(REFUSAL_WORDS[found.why]));
    cursor = found.cursor;
    busy = found.busy ? busy + 1 : 0;
    if (busy >= BUSY_IN_A_ROW) return unanswered(new Error('clips.err.engine'), { why: 'busy', asked });
    if (found.busy) await sleep(BUSY_WAIT_MS);
  }
  return signal.aborted ? null : unanswered(new Error('clips.err.engine'), { why: 'endless', asked: MOST_CALLS });
}

/* ── the sentence above the field, and the control beside it ─────────────── */

/** What a start would make, as the choices have it. */
export type Made = { readonly format: RunFormat; readonly count: number };

export type FieldSentence = { readonly key: MessageKey; readonly params?: Params; readonly failed: boolean };

export function sentenceOf(input: {
  readonly state: FieldState;
  readonly failure: Failure | null;
  readonly inside: boolean;
  readonly noChannel: boolean;
  readonly made: Made;
  /** the field rests on the Takeout way, which is open here */
  readonly archive?: boolean;
}): FieldSentence {
  const { state, made } = input;
  const ofField = state.kind === 'refused' || state.kind === 'chosen' ? state.failure : null;
  // a video Google hands over can be started past a file that was not it: a start refused since is the newer word
  const failure = ofField ?? input.failure ?? (state.kind === 'picked' ? state.failure : null);
  if (failure) return { key: failure.key, params: failure.params, failed: true };
  if (state.kind === 'reading') return { key: 'lts.field.reading', failed: false };
  if (state.kind === 'looking' && state.chosen) return { key: 'lts.field.checking', failed: false };
  if (state.kind === 'chosen') return { key: 'lts.field.needsFile', failed: false };
  if (isSettled(state)) {
    const key = made.format === 'stories' ? 'lts.field.ready.stories' : 'lts.field.ready.clips';
    return { key, params: { n: made.count }, failed: false };
  }
  if (input.noChannel) return { key: 'lts.field.noChannel', failed: false };
  return { key: input.archive ? 'lts.field.takeoutSteps' : addLineKey(input.inside), failed: false };
}

export type FieldControl = 'cure' | 'customise' | 'connect' | 'takeout';

/** The one control beside the sentence; a cure for a refused start stands where "Customise" would. */
export function controlOf(input: { readonly state: FieldState; readonly noChannel: boolean; readonly cured: boolean; readonly archive?: boolean }): FieldControl | null {
  if (input.cured) return 'cure';
  if (isSettled(input.state)) return 'customise';
  if (input.noChannel) return 'connect';
  return input.archive ? 'takeout' : null;
}
