import { describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { REFUSAL_WORDS, type ChosenVideo, type FindAnswer, type FindCursor, type FindRefusal, type FoundVideo, type PickedVideo } from '@/lib/templates/content-repost/find';

import {
  FIRST_CURSOR,
  IDLE,
  SAMPLE_STATE,
  afterSample,
  chosenOf,
  controlOf,
  draftOf,
  keptOf,
  letGo,
  readyOf,
  searchFor,
  sentenceOf,
  takenFromList,
  takesFile,
  wayOf,
  whenNamed,
  type FieldState,
  type Find,
  type SearchControl,
} from './source-field-model';

const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (type: string, content: readonly number[]): number[] => [...u32(8 + content.length), ...[...type].map((letter) => letter.charCodeAt(0)), ...content];
/** A file the length reader can read: 46 minutes 16 seconds. */
const MP4 = new Uint8Array(box('moov', box('mvhd', [0, 0, 0, 0, ...u32(0), ...u32(0), ...u32(1000), ...u32(2_776_000)])));

const file = new File([MP4], 'my video.mp4', { type: 'video/mp4' });
const video: FoundVideo = { videoId: 'abc123def45', accountId: 'account-1', title: 'My video', picture: null };
const facts = { name: 'my video.mp4', sizeBytes: MP4.length, durationMs: 2_776_000 };

const found = ok<FindAnswer>({ state: 'found', video });
const cursorAt = (channel: number): FindCursor => ({ ...FIRST_CURSOR, channel });
const more = (cursor: FindCursor = FIRST_CURSOR) => ok<FindAnswer>({ state: 'more', cursor });
const busy = ok<FindAnswer>({ state: 'more', cursor: FIRST_CURSOR, busy: true });

const listener = () => vi.fn<NonNullable<SearchControl['troubled']>>();

/** A search whose action answers in turn (the last answer for ever after), with its waits counted and not waited. */
async function search(answers: readonly Awaited<ReturnType<Find>>[], signal: AbortSignal = new AbortController().signal) {
  let call = 0;
  const find = vi.fn<Find>(async () => answers[Math.min(call++, answers.length - 1)]!);
  const sleep = vi.fn(async (_ms: number) => {});
  const troubled = listener();
  const state = await searchFor(file, find, { signal, sleep, troubled });
  return { state, find, sleep, troubled };
}

const times = <T>(count: number, value: T): T[] => new Array<T>(count).fill(value);
const engineRefusal: FieldState = { kind: 'refused', failure: { ok: false, key: 'clips.err.engine' } };
const gaveUp = new Error('clips.err.engine');

describe('searchFor', () => {
  it('asks with the file’s facts from the start of the list, and holds what is found', async () => {
    const { state, find } = await search([found]);

    expect(find).toHaveBeenCalledExactlyOnceWith(facts, FIRST_CURSOR);
    expect(state).toEqual({ kind: 'found', file, facts, video });
  });

  it('asks again from where each answer left off', async () => {
    const { state, find } = await search([more(cursorAt(1)), more(cursorAt(2)), found]);

    expect(find.mock.calls.map(([, cursor]) => cursor.channel)).toEqual([0, 1, 2]);
    expect(state?.kind).toBe('found');
  });

  it('gives each refusal its own words, which is an answer and no trouble', async () => {
    for (const why of Object.keys(REFUSAL_WORDS) as FindRefusal[]) {
      const { state, troubled } = await search([ok<FindAnswer>({ state: 'refused', why })]);

      expect(state, why).toEqual({ kind: 'refused', failure: { ok: false, key: REFUSAL_WORDS[why] } });
      expect(troubled, why).not.toHaveBeenCalled();
    }
  });

  it('ends with an action’s own failure, its parameters kept', async () => {
    const failure = fail('err.saveFailed', { detail: 'the disk is full' });
    const { state, find, troubled } = await search([failure]);

    expect(state).toEqual({ kind: 'refused', failure });
    expect(find).toHaveBeenCalledOnce();
    expect(troubled).not.toHaveBeenCalled();
  });

  it('waits a second after a busy answer', async () => {
    const { state, sleep } = await search([...times(29, busy), found]);

    expect(state?.kind).toBe('found');
    expect(sleep).toHaveBeenCalledTimes(29);
    expect(new Set(sleep.mock.calls.map(([ms]) => ms))).toEqual(new Set([1000]));
  });

  it('gives up after thirty busy answers in a row, and tells it once', async () => {
    const { state, find, troubled } = await search([busy]);

    expect(state).toEqual(engineRefusal);
    expect(find).toHaveBeenCalledTimes(30);
    expect(troubled).toHaveBeenCalledExactlyOnceWith(gaveUp, { why: 'busy', asked: 30 });
  });

  it('starts the busy count over at an answer that is not busy, and asks again at once', async () => {
    const { state, sleep } = await search([...times(29, busy), more(), ...times(29, busy), found]);

    expect(state?.kind).toBe('found');
    expect(sleep).toHaveBeenCalledTimes(58);
  });

  it('asks on while the cursor stays where it was', async () => {
    const { state, find, sleep } = await search([...times(60, more()), found]);

    expect(state?.kind).toBe('found');
    expect(find).toHaveBeenCalledTimes(61);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('gives up after 500 requests, and tells it once', async () => {
    const { state, find, troubled } = await search([more()]);

    expect(state).toEqual(engineRefusal);
    expect(find).toHaveBeenCalledTimes(500);
    expect(troubled).toHaveBeenCalledExactlyOnceWith(gaveUp, { why: 'endless', asked: 500 });
  });

  /** A search whose second request throws this. */
  async function thrownWith(error: Error) {
    const find = vi.fn<Find>().mockResolvedValueOnce(more()).mockRejectedValue(error);
    const troubled = listener();
    const state = await searchFor(file, find, { signal: new AbortController().signal, sleep: async () => {}, troubled });
    return { state, troubled };
  }

  it('turns a request nothing answered into a failure, and tells it once', async () => {
    const error = new Error('fetch failed');
    const { state, troubled } = await thrownWith(error);

    expect(state).toEqual(engineRefusal);
    expect(troubled).toHaveBeenCalledExactlyOnceWith(error, { why: 'thrown', asked: 2 });
  });

  it('says to reload when the page is from an earlier build', async () => {
    const { state } = await thrownWith(Object.assign(new Error('Loading chunk 9 failed.'), { name: 'ChunkLoadError' }));

    expect(state).toEqual({ kind: 'refused', failure: { ok: false, key: 'err.stale.body' } });
  });

  it('changes nothing once aborted before it asks', async () => {
    const control = new AbortController();
    control.abort();
    const { state, find, troubled } = await search([found], control.signal);

    expect(state).toBeNull();
    expect(find).not.toHaveBeenCalled();
    expect(troubled).not.toHaveBeenCalled();
  });

  it('changes and tells nothing once aborted while it waits, whether an answer comes or a throw', async () => {
    const endings: readonly (() => Awaited<ReturnType<Find>>)[] = [
      () => found,
      () => {
        throw new Error('fetch failed');
      },
    ];
    for (const end of endings) {
      const control = new AbortController();
      const troubled = listener();
      const find = vi.fn<Find>(async () => {
        control.abort();
        return end();
      });

      await expect(searchFor(file, find, { signal: control.signal, sleep: async () => {}, troubled })).resolves.toBeNull();
      expect(troubled).not.toHaveBeenCalled();
    }
  });

  it('asks nothing more once aborted while it sleeps', async () => {
    const control = new AbortController();
    const find = vi.fn<Find>(async () => busy);
    const sleep = async (): Promise<void> => control.abort();
    const troubled = listener();

    await expect(searchFor(file, find, { signal: control.signal, sleep, troubled })).resolves.toBeNull();
    expect(find).toHaveBeenCalledOnce();
    expect(troubled).not.toHaveBeenCalled();
  });
});

const foundState: FieldState = { kind: 'found', file, facts, video };
/** A video whose file Google may hand over, named by its link or on the channel's list. */
const handedOver: PickedVideo = { ...video, rowId: 'row-1', seconds: 60 };
const pickedState: FieldState = { kind: 'picked', video: handedOver, failure: null };
const pickedWrongFile: FieldState = { kind: 'picked', video: handedOver, failure: fail('clips.err.fileMismatch') };
const pickedChecking: FieldState = { kind: 'looking', name: 'my video.mp4', chosen: handedOver };
const pickedProven: FieldState = { kind: 'found', file, facts, video, chosen: handedOver };
const refusedState: FieldState = { kind: 'refused', failure: fail('lts.refuse.none') };
const lookingState: FieldState = { kind: 'looking', name: 'my video.mp4' };

/** A video named by its link or on the channel's list, whose file has not come yet. */
const named: ChosenVideo = { ...video, seconds: 2776 };
const chosenState: FieldState = { kind: 'chosen', video: named, failure: null };
const wrongFile: FieldState = { kind: 'chosen', video: named, failure: fail('clips.err.fileMismatch') };
const checkingState: FieldState = { kind: 'looking', name: 'my video.mp4', chosen: named };
const provenState: FieldState = { kind: 'found', file, facts, video, chosen: named };
const readingState: FieldState = { kind: 'reading', link: 'https://youtu.be/abc123def45' };

describe('a video named by its link', () => {
  it('waits for its file, unless it stands on a list Google hands files over from', () => {
    expect(whenNamed(named)).toEqual(chosenState);
    expect(whenNamed(handedOver)).toEqual(pickedState);
  });
});

describe('a video taken from the channel’s list', () => {
  const listed = { rowId: 'row-1', videoId: 'dQw4w9WgXcQ', accountId: 'account-1', title: 'A day by the sea', picture: null, seconds: 2776 };

  it('waits for its file, as one named by a link does', () => {
    const { rowId: _rowId, ...named } = listed;
    expect(takenFromList(listed, false)).toEqual({ kind: 'chosen', video: named, failure: null });
  });

  it('needs none where Google hands it over', () => {
    expect(takenFromList(listed, true)).toEqual({ kind: 'picked', video: listed, failure: null });
  });
});

describe('a video whose file Google may hand over', () => {
  const base = { failure: null, inside: true, noChannel: false, made: { format: 'clips', count: 5 } } as const;

  it('takes its person’s own file too, held to that one video', () => {
    for (const state of [pickedState, pickedWrongFile, pickedChecking, pickedProven]) expect(chosenOf(state), state.kind).toBe(handedOver);
    expect(readyOf(pickedProven)).toEqual({ kind: 'file', file, facts, video });
  });

  it('can still start once a file was not it, says why the file was not, and then why a start since was refused', () => {
    expect(readyOf(pickedWrongFile)).toMatchObject({ kind: 'picked', video: handedOver });
    expect(sentenceOf({ ...base, state: pickedWrongFile })).toEqual({ key: 'clips.err.fileMismatch', failed: true });
    expect(sentenceOf({ ...base, state: pickedWrongFile, failure: fail('clips.err.engine') }).key).toBe('clips.err.engine');
  });

  it('is what is left when its file is put down or the field comes back, with nothing said against it', () => {
    for (const state of [pickedChecking, pickedProven]) expect(letGo(state), state.kind).toEqual(pickedState);
    for (const state of [pickedState, pickedWrongFile]) expect(letGo(state)).toBe(IDLE);
    for (const state of [pickedState, pickedWrongFile, pickedChecking, pickedProven]) expect(keptOf(state), state.kind).toEqual(pickedState);
  });
});

describe('a video chosen before its file', () => {
  it('is nothing to start on until its file has come', () => {
    for (const state of [readingState, chosenState, wrongFile, checkingState]) expect(readyOf(state), state.kind).toBeNull();
    expect(readyOf(provenState)).toEqual({ kind: 'file', file, facts, video });
  });

  it('came by the upload’s way, since its file still has to', () => {
    for (const state of [readingState, chosenState, checkingState, provenState]) expect(wayOf(state), state.kind).toBe('upload');
  });

  it('is the video a file is held to, for as long as it is chosen', () => {
    for (const state of [chosenState, wrongFile, checkingState, provenState]) expect(chosenOf(state), state.kind).toBe(named);
    for (const state of [IDLE, readingState, lookingState, foundState, refusedState, SAMPLE_STATE]) expect(chosenOf(state), state.kind).toBeNull();
  });

  it('is asked for its file, and says why the last one was not it', () => {
    const base = { failure: null, inside: false, noChannel: false, made: { format: 'clips', count: 5 } } as const;
    expect(sentenceOf({ ...base, state: chosenState })).toEqual({ key: 'lts.field.needsFile', failed: false });
    expect(sentenceOf({ ...base, state: wrongFile })).toEqual({ key: 'clips.err.fileMismatch', failed: true });
    expect(sentenceOf({ ...base, state: readingState })).toEqual({ key: 'lts.field.reading', failed: false });
    expect(sentenceOf({ ...base, state: checkingState })).toEqual({ key: 'lts.field.checking', failed: false });
  });

  it('is let go of in two steps: its file first, then the video', () => {
    for (const state of [provenState, checkingState]) expect(letGo(state), state.kind).toEqual(chosenState);
    for (const state of [chosenState, wrongFile, foundState, lookingState, pickedState, refusedState, readingState]) expect(letGo(state), state.kind).toBe(IDLE);
  });

  it('is kept by the page while the field is away, and a file never is', () => {
    for (const state of [chosenState, wrongFile, checkingState, provenState]) expect(keptOf(state), state.kind).toEqual(chosenState);
    for (const state of [IDLE, readingState, lookingState, foundState, refusedState, SAMPLE_STATE]) expect(keptOf(state), state.kind).toBeNull();
  });

  it('stays whatever the sample does', () => {
    for (const state of [readingState, chosenState, checkingState]) {
      expect(afterSample(state, true)).toBe(state);
      expect(afterSample(state, false)).toBe(state);
    }
  });

  it('offers no control of a start that cannot come yet', () => {
    for (const state of [readingState, chosenState, checkingState]) expect(controlOf({ state, noChannel: false, cured: false }), state.kind).toBeNull();
  });
});

describe('the link in the field’s text', () => {
  it('stays there while it is read and once it is refused, and nothing else puts text in it', () => {
    expect(draftOf(readingState)).toBe('https://youtu.be/abc123def45');
    expect(draftOf({ ...refusedState, link: 'not a link' } as FieldState)).toBe('not a link');
    for (const state of [undefined, IDLE, refusedState, chosenState]) expect(draftOf(state)).toBe('');
  });
});

describe('what the field reports and takes', () => {
  it('is ready with a found file or the sample, and with nothing else', () => {
    expect(readyOf(foundState)).toEqual({ kind: 'file', file, facts, video });
    expect(readyOf(SAMPLE_STATE)).toEqual({ kind: 'sample' });
    expect(readyOf(pickedState)).toEqual({ kind: 'picked', video: handedOver });
    for (const state of [IDLE, lookingState, refusedState]) expect(readyOf(state), state.kind).toBeNull();
  });

  it('shows the sample when it arrives and no file is held, and drops it when it goes', () => {
    expect(afterSample(IDLE, true)).toBe(SAMPLE_STATE);
    expect(afterSample(refusedState, true)).toBe(SAMPLE_STATE);
    expect(afterSample(SAMPLE_STATE, false)).toBe(IDLE);
  });

  it('keeps a chosen file whatever the sample does', () => {
    for (const state of [lookingState, foundState, pickedState]) {
      expect(afterSample(state, true)).toBe(state);
      expect(afterSample(state, false)).toBe(state);
    }
  });

  it('takes a file by a built way only, and never by the channel way', () => {
    expect(takesFile(IDLE, 'upload')).toBe(true);
    for (const way of ['automatic', 'cloud-folder', 'takeout'] as const) expect(takesFile(IDLE, way), way).toBe(false);
  });

  it('takes the file of a video that is named, by whichever way it was', () => {
    for (const state of [pickedState, pickedWrongFile]) expect(takesFile(state, 'automatic')).toBe(true);
  });
});

describe('the way a held video came in by', () => {
  it('is the channel for a picked one, the upload for anything a file brought, and none for an empty field', () => {
    expect(wayOf(pickedState)).toBe('automatic');
    for (const state of [lookingState, foundState, refusedState, SAMPLE_STATE]) expect(wayOf(state), state.kind).toBe('upload');
    expect(wayOf(IDLE)).toBeNull();
  });
});

describe('the sentence above the field', () => {
  const base = { state: IDLE, failure: null, inside: false, noChannel: false, made: { format: 'clips', count: 5 } } as const;

  it('asks for a video while the field is empty or looking', () => {
    expect(sentenceOf(base)).toEqual({ key: 'lts.add.body', failed: false });
    expect(sentenceOf({ ...base, state: lookingState }).key).toBe('lts.add.body');
  });

  it('says what will be made of a found video or the sample', () => {
    for (const state of [foundState, pickedState]) expect(sentenceOf({ ...base, state })).toEqual({ key: 'lts.field.ready.clips', params: { n: 5 }, failed: false });
    expect(sentenceOf({ ...base, state: SAMPLE_STATE, made: { format: 'stories', count: 8 } })).toEqual({ key: 'lts.field.ready.stories', params: { n: 8 }, failed: false });
  });

  it('says why the file was refused, or why the start was, with the parameters', () => {
    const failure = fail('err.saveFailed', { detail: 'the disk is full' });

    expect(sentenceOf({ ...base, state: foundState, failure })).toEqual({ key: 'err.saveFailed', params: { detail: 'the disk is full' }, failed: true });
    // the file's own refusal is newer than a start that was refused before it
    expect(sentenceOf({ ...base, state: refusedState, failure }).key).toBe('lts.refuse.none');
  });

  it('asks for a channel before a file can be dropped', () => {
    expect(sentenceOf({ ...base, noChannel: true }).key).toBe('lts.field.noChannel');
  });
});

describe('the control beside the sentence', () => {
  it('customises a found video or the sample', () => {
    for (const state of [foundState, pickedState, SAMPLE_STATE]) expect(controlOf({ state, noChannel: false, cured: false })).toBe('customise');
    for (const state of [IDLE, lookingState, refusedState]) expect(controlOf({ state, noChannel: false, cured: false })).toBeNull();
  });

  it('gives its place to a cure', () => {
    expect(controlOf({ state: foundState, noChannel: false, cured: true })).toBe('cure');
  });

  it('connects a channel when there is none', () => {
    expect(controlOf({ state: IDLE, noChannel: true, cured: false })).toBe('connect');
  });
});

describe('the Takeout face at rest', () => {
  const base = { state: IDLE, failure: null, inside: false, noChannel: false, made: { format: 'clips', count: 5 }, archive: true } as const;
  const control = { state: IDLE, noChannel: false, cured: false, archive: true } as const;

  it('says the clicks left in Google Takeout, beside the button that opens it', () => {
    expect(sentenceOf(base)).toEqual({ key: 'lts.field.takeoutSteps', failed: false });
    expect(controlOf(control)).toBe('takeout');
  });

  it('asks for a channel first, and says a refused start before anything', () => {
    expect(sentenceOf({ ...base, noChannel: true }).key).toBe('lts.field.noChannel');
    expect(controlOf({ ...control, noChannel: true })).toBe('connect');
    expect(sentenceOf({ ...base, failure: fail('err.saveFailed', { detail: 'full' }) }).failed).toBe(true);
    expect(controlOf({ ...control, cured: true })).toBe('cure');
  });
});
