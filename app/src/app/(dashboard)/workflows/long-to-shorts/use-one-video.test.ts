import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import { fail, ok } from '@/lib/action-result';
import type { EngineConnection, WorkflowInstall } from '@/lib/workspace/types';

import type * as Choices from './customise-model';
import { EMPTY_DRAFT } from './setup-model';
import { readyOf, whenNamed, type KeptState } from './source-field-model';
import { useOneVideo } from './use-one-video';

/**
 * The hook that takes one video from its file to its run. The repo has no DOM test library, so React's `useState`,
 * `useRef` and `useEffect` are kept here by hand: `render` calls the hook again and runs the effects whose
 * dependencies changed.
 */

const host = vi.hoisted(() => ({
  slots: [] as unknown[],
  slot: 0,
  deps: [] as (readonly unknown[])[],
  effect: 0,
  due: [] as Array<() => void>,
  said: [] as string[],
  installs: [] as unknown[],
  source: { destinations: vi.fn(), sample: vi.fn(), start: vi.fn(), find: vi.fn(), readLink: vi.fn(), checkFile: vi.fn(), google: { start: vi.fn() } },
  waiting: vi.fn(),
  uploads: { start: vi.fn(), show: vi.fn() },
  retry: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const at = host.slot++;
    if (!(at in host.slots)) host.slots[at] = initial;
    return [
      host.slots[at],
      (next: unknown) => {
        host.slots[at] = typeof next === 'function' ? (next as (was: unknown) => unknown)(host.slots[at]) : next;
      },
    ];
  },
  useRef: (initial: unknown) => {
    const at = host.slot++;
    if (!(at in host.slots)) host.slots[at] = { current: initial };
    return host.slots[at];
  },
  useEffect: (effect: () => void, deps: readonly unknown[]) => {
    const at = host.effect++;
    const was = host.deps[at];
    if (!was || deps.some((dep, i) => !Object.is(dep, was[i]))) host.due.push(effect);
    host.deps[at] = deps;
  },
}));
vi.mock('../clips-source', () => ({ useClipsSource: () => host.source }));
vi.mock('@/components/uploads/upload-provider', () => ({ useUploads: () => host.uploads }));
vi.mock('@/lib/workspace/provider', () => ({ useWorkspace: () => ({ view: { data: { installs: host.installs } }, retry: host.retry }) }));
vi.mock('./customise-model', async (original) => ({
  ...(await original<typeof Choices>()),
  useChoices: () => [EMPTY_DRAFT, vi.fn()],
}));

const FIRST = 'a0000000-0000-4000-8000-000000000001';
const SECOND = 'a0000000-0000-4000-8000-000000000002';
const INSTALL_FIRST = 'b0000000-0000-4000-8000-000000000001';
const INSTALL_SECOND = 'b0000000-0000-4000-8000-000000000002';
const CONNECTIONS = [{ id: FIRST }, { id: SECOND }] as EngineConnection[];

const install = (id: string, connectionId: string, rest: Partial<WorkflowInstall> = {}): WorkflowInstall =>
  ({ id, connectionId, templateId: 'content-repost', status: 'active', ...rest }) as WorkflowInstall;

const FILE = { name: 'talk.mp4', size: 100 } as File;
const FACTS = { name: 'talk.mp4', sizeBytes: 100, durationMs: 60_000 };
const READY = { kind: 'file', file: FILE, facts: FACTS, video: { videoId: 'dQw4w9WgXcQ', accountId: 'acc', title: 'A talk', picture: '' } } as const;

const render = (chosen = SECOND, first: KeptState | null = null, fromGoogle = false) => {
  host.slot = 0;
  host.effect = 0;
  const hook = useOneVideo;
  const out = hook({ connections: CONNECTIONS, chosen, mode: 'clips', first, fromGoogle, onWaiting: host.waiting });
  for (const effect of host.due.splice(0)) effect();
  return out;
};

/** Lets what the effects asked for answer. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

beforeEach(() => {
  host.slots = [];
  host.deps = [];
  host.due = [];
  host.said = [];
  host.installs = [install(INSTALL_FIRST, FIRST), install(INSTALL_SECOND, SECOND)];
  host.source.destinations.mockReset().mockResolvedValue(ok({ accounts: [] }));
  host.source.sample.mockReset().mockResolvedValue(ok(null));
  host.source.start.mockReset().mockResolvedValue(ok({ runId: 'run-1' }));
  host.source.google.start.mockReset().mockResolvedValue(ok({ jobId: 'job-1' }));
  host.waiting.mockReset();
  host.uploads.start.mockReset().mockImplementation(() => host.said.push('upload'));
  host.uploads.show.mockReset().mockImplementation(() => host.said.push('show'));
  host.retry.mockReset();
});

describe('one video, from its file to its run', () => {
  it('starts on the chosen connection’s install, then uploads the chosen file before the run is shown', async () => {
    render().onReady(READY);
    await settle();

    await render().process();

    expect(host.source.start.mock.calls).toEqual([
      [INSTALL_SECOND, { from: 'file', videoId: 'dQw4w9WgXcQ', accountId: 'acc', file: FACTS }, { quality: 'max', count: 3, destinations: [] }],
    ]);
    expect(host.uploads.start).toHaveBeenCalledWith('run-1', FILE);
    expect(host.said).toEqual(['upload', 'show']);
    expect(host.retry).toHaveBeenCalledOnce();
    const after = render();
    expect([after.fieldTurn, after.countOf('run-1'), after.countOf('another')]).toEqual([1, 3, null]);
  });

  it('waits for the accounts to be read', async () => {
    host.source.destinations.mockReturnValue(new Promise(() => undefined));
    render().onReady(READY);

    const reading = render();
    expect(reading.busy).toBe(true);
    await reading.process();

    expect(host.source.start).not.toHaveBeenCalled();
  });

  it('takes one press: a second one while the start is on its way does nothing', async () => {
    render().onReady(READY);
    await settle();
    const page = render();

    await Promise.all([page.process(), page.process()]);

    expect(host.source.start).toHaveBeenCalledOnce();
    expect(host.uploads.start).toHaveBeenCalledOnce();
  });

  it('keeps the whole refusal for the field, uploads nothing, and drops it when the next press starts', async () => {
    const refused = fail('engine.err.unreachable', { detail: 'down' });
    host.source.start.mockResolvedValueOnce(refused);
    render().onReady(READY);
    await settle();

    await render().process();
    expect(render().failure).toEqual(refused);
    expect(host.uploads.start).not.toHaveBeenCalled();
    expect(render().fieldTurn).toBe(0);

    await render().process();
    expect(render().failure).toBeNull();
  });

  // the run may well have been made: "try again in a moment" would say it was not
  it('says a start that got no answer may have been made', async () => {
    host.source.start.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render().onReady(READY);
    await settle();

    await expect(render().process()).rejects.toThrow('Failed to fetch');

    expect(render().failure).toEqual(fail('err.unanswered'));
    expect(host.uploads.start).not.toHaveBeenCalled();
  });

  it('drops a refusal when the file changes', async () => {
    host.source.start.mockResolvedValueOnce(fail('clips.err.notSetUp'));
    render().onReady(READY);
    await settle();
    await render().process();

    render().onReady(null);

    expect(render().failure).toBeNull();
  });

  it('starts the sample by its word alone, and uploads nothing', async () => {
    render().onReady({ kind: 'sample' });
    await settle();

    await render().process();

    expect(host.source.start.mock.calls[0]?.[1]).toEqual({ from: 'sample' });
    expect(host.uploads.start).not.toHaveBeenCalled();
    expect(host.said).toEqual(['show']);
  });

  it('puts down a sample the server no longer has, and keeps the sentence that says so until a file is brought', async () => {
    host.installs = [install(INSTALL_SECOND, SECOND, { sample: {} as never })];
    host.source.sample.mockResolvedValue(ok({ title: 'Sample', picture: '' }));
    host.source.start.mockResolvedValueOnce(fail('lts.sample.gone'));
    render();
    await settle();
    render().onReady({ kind: 'sample' });

    await render().process();
    expect(render().sample).toBeNull();
    // the field, its sample gone, has nothing to start on
    render().onReady(null);
    expect(render().failure).toEqual(fail('lts.sample.gone'));
    expect(render().busy).toBe(false);

    // a file being looked for
    render().onReady(null);
    expect(render().failure).toBeNull();
  });

  it('keeps the sample when its start is refused for another reason, so it can be pressed again', async () => {
    const video = { title: 'Sample', picture: '' };
    host.installs = [install(INSTALL_SECOND, SECOND, { sample: {} as never })];
    host.source.sample.mockResolvedValue(ok(video));
    host.source.start.mockResolvedValueOnce(fail('engine.err.unreachable'));
    render();
    await settle();
    render().onReady({ kind: 'sample' });

    await render().process();
    expect(render().sample).toEqual(video);
    expect(render().failure).toEqual(fail('engine.err.unreachable'));
  });

  describe('when a run of the video is already there', () => {
    const ASKED = [INSTALL_SECOND, { from: 'file', videoId: 'dQw4w9WgXcQ', accountId: 'acc', file: FACTS }, { quality: 'max', count: 3, destinations: [] }] as const;
    const SAID = [ASKED[0], ASKED[1], { ...ASKED[2], evenIfRunning: true }] as const;

    /** The file pressed on, and the server's answer that its video already has a run. */
    const pressed = async (): Promise<void> => {
      host.source.start.mockResolvedValueOnce(fail('clips.err.alreadyRunning'));
      render().onReady(READY);
      await settle();
      await render().process();
    };

    it('asks, naming the video, with no refusal on the field, nothing uploaded and no run shown', async () => {
      await pressed();

      const page = render();
      expect([page.alreadyRunning, page.failure, page.busy, page.fieldTurn]).toEqual(['A talk', null, false, 0]);
      expect(host.source.start.mock.calls).toEqual([ASKED]);
      expect(host.said).toEqual([]);
    });

    it('starts nothing when it is dismissed, and asks again on the next press', async () => {
      await pressed();
      render().dismissAlreadyRunning();

      const page = render();
      expect([page.alreadyRunning, page.failure, page.fieldTurn]).toEqual([null, null, 0]);
      expect(host.source.start).toHaveBeenCalledOnce();

      host.source.start.mockResolvedValueOnce(fail('clips.err.alreadyRunning'));
      await page.process();
      expect(render().alreadyRunning).toBe('A talk');
      // the press on the field never carries the word
      expect(host.source.start.mock.calls).toEqual([ASKED, ASKED]);
    });

    it('starts it once with the person’s word, however fast it is pressed, then uploads the file and shows the run', async () => {
      await pressed();
      const page = render();

      await Promise.all([page.startAnyway(), page.startAnyway()]);

      expect(host.source.start.mock.calls).toEqual([ASKED, SAID]);
      expect(host.uploads.start.mock.calls).toEqual([['run-1', FILE]]);
      expect(host.said).toEqual(['upload', 'show']);
      const after = render();
      expect([after.alreadyRunning, after.failure, after.fieldTurn, after.countOf('run-1')]).toEqual([null, null, 1, 3]);
    });

    it('starts the video the question was about, though the field changed while the server was answering', async () => {
      let answer: (said: unknown) => void = () => undefined;
      host.source.start.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      render().onReady(READY);
      await settle();
      const press = render().process();
      render().onReady({ ...READY, file: { name: 'other.mp4', size: 5 } as File, video: { ...READY.video, videoId: 'otherVideo1', title: 'Another talk' } });
      answer(fail('clips.err.alreadyRunning'));
      await press;

      expect(render().alreadyRunning).toBe('A talk');
      await render().startAnyway();
      expect(host.source.start.mock.calls[1]).toEqual(SAID);
      expect(host.uploads.start).toHaveBeenCalledWith('run-1', FILE);
    });

    it('says a refusal of the second call on the field, even the same one, and never asks twice', async () => {
      for (const refused of [fail('clips.err.notOnChannel'), fail('clips.err.alreadyRunning')]) {
        await pressed();
        host.source.start.mockResolvedValueOnce(refused);
        await render().startAnyway();
        expect([render().alreadyRunning, render().failure]).toEqual([null, refused]);
      }
      expect(host.said).toEqual([]);
    });

    it('names the sample too, and starts it by its word', async () => {
      host.installs = [install(INSTALL_SECOND, SECOND, { sample: {} as never })];
      host.source.sample.mockResolvedValue(ok({ title: '', picture: null, fileName: 'sample.mp4' }));
      host.source.start.mockResolvedValueOnce(fail('clips.err.alreadyRunning'));
      render();
      await settle();
      render().onReady({ kind: 'sample' });
      await render().process();

      expect(render().alreadyRunning).toBe('sample.mp4');
      await render().startAnyway();
      expect(host.source.start.mock.calls[1]).toEqual([INSTALL_SECOND, { from: 'sample' }, SAID[2]]);
      expect(host.said).toEqual(['show']);
    });
  });

  it('asks for a sample only on an install that keeps one, and never shows it for another', async () => {
    const video = { title: 'Sample', picture: '' };
    host.installs = [install(INSTALL_FIRST, FIRST), install(INSTALL_SECOND, SECOND, { sample: {} as never })];
    host.source.sample.mockResolvedValue(ok(video));

    render(FIRST);
    await settle();
    expect(host.source.sample).not.toHaveBeenCalled();

    render(SECOND);
    await settle();
    expect(host.source.sample.mock.calls).toEqual([[INSTALL_SECOND]]);
    expect(render(SECOND).sample).toEqual(video);
    expect(render(FIRST).sample).toBeNull();
  });
});

describe('a video picked from the channel', () => {
  const picked = { rowId: 'row-1', videoId: 'dQw4w9WgXcQ', accountId: 'acc', title: 'A talk', picture: null, seconds: 60 };
  const press = async () => {
    render().onReady({ kind: 'picked', video: picked });
    await settle();
    await render().process();
    return render();
  };

  it('is asked of Google by its row, uploads nothing, opens no run, and leaves the field empty', async () => {
    const after = await press();
    expect(host.source.google.start.mock.calls).toEqual([[INSTALL_SECOND, 'row-1', { quality: 'max', count: 3, destinations: [] }]]);
    expect(host.source.start).not.toHaveBeenCalled();
    expect(host.said).toEqual([]);
    expect(host.waiting).toHaveBeenCalledOnce();
    expect([after.fieldTurn, after.consent, after.failure]).toEqual([1, null, null]);
  });

  it('opens the consent when Google may not hand it over yet, and says no failure', async () => {
    host.source.google.start.mockResolvedValue(fail('google.why.grant-ended'));
    const asked = await press();
    expect([asked.consent, asked.failure, asked.fieldTurn]).toEqual([picked, null, 0]);
    asked.dismissConsent();
    expect(render().consent).toBeNull();
  });

  it('is asked about first when it already waits or has a run, and then started with the person’s word', async () => {
    host.source.google.start.mockResolvedValueOnce(fail('clips.err.alreadyRunning'));
    const asked = await press();
    expect(asked.alreadyRunning).toBe('A talk');
    await asked.startAnyway();
    expect(host.source.google.start.mock.calls[1]?.[2]).toMatchObject({ evenIfRunning: true });
    expect(host.waiting).toHaveBeenCalledOnce();
  });

  it('says any other refusal in the field', async () => {
    host.source.google.start.mockResolvedValue(fail('google.why.not-public'));
    expect((await press()).failure).toEqual(fail('google.why.not-public'));
  });
});

describe('a video named before its file', () => {
  it.each([true, false])('is asked about by its link with what its person is offered: from Google %j', async (fromGoogle) => {
    host.source.readLink.mockReset().mockResolvedValue(fail('eng.err.tooMany'));
    expect(await render(SECOND, null, fromGoogle).readLink('https://youtu.be/dQw4w9WgXcQ')).toEqual(fail('eng.err.tooMany'));
    expect(host.source.readLink).toHaveBeenCalledExactlyOnceWith('https://youtu.be/dQw4w9WgXcQ', fromGoogle);
  });

  const CHOSEN = { videoId: 'dQw4w9WgXcQ', accountId: 'acc', title: 'A talk', picture: null, seconds: 60 };
  const PICKED = whenNamed({ ...CHOSEN, rowId: 'row-1' });

  it('is kept for the next mounting of the field, until the field says otherwise', () => {
    render().keep(whenNamed(CHOSEN));
    expect(render().kept).toEqual(whenNamed(CHOSEN));

    render().keep(null);
    expect(render().kept).toBeNull();
  });

  it('is there from the first when the person came back with one', () => {
    expect(render(SECOND, PICKED).kept).toBe(PICKED);
  });

  it('goes once its run starts, so the field is mounted afresh with nothing in it', async () => {
    render().keep(whenNamed(CHOSEN));
    render().onReady(READY);
    await settle();
    await render().process();

    const after = render();
    expect([after.fieldTurn, after.kept]).toEqual([1, null]);
  });

  it('goes once Google is asked for it', async () => {
    render(SECOND, PICKED).onReady(readyOf(PICKED));
    await settle();
    await render(SECOND, PICKED).process();

    const after = render(SECOND, PICKED);
    expect([after.fieldTurn, after.kept]).toEqual([1, null]);
  });

  it('stays when its start is refused', async () => {
    host.source.start.mockResolvedValue(fail('clips.err.fileMismatch'));
    render().keep(whenNamed(CHOSEN));
    render().onReady(READY);
    await settle();
    await render().process();

    expect(render().kept).toEqual(whenNamed(CHOSEN));
  });
});
