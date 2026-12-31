import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import { fail, ok } from '@/lib/action-result';
import type { ChosenVideo } from '@/lib/templates/content-repost/find';

import { SAMPLE_STATE, waitingForFile, type FieldState } from './source-field-model';
import { useField } from './use-field';

/**
 * What the field does with what it is given. The repo has no DOM test library, so React's hooks are kept here by hand,
 * as in `use-one-video.test.ts`: `render` calls the hook again and runs the effects whose dependencies changed.
 */

const host = vi.hoisted(() => ({
  slots: [] as unknown[],
  slot: 0,
  deps: [] as (readonly unknown[] | undefined)[],
  effect: 0,
  due: [] as Array<() => void>,
  report: vi.fn(),
}));

vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const at = host.slot++;
    if (!(at in host.slots)) host.slots[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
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
  useEffect: (effect: () => void, deps?: readonly unknown[]) => {
    const at = host.effect++;
    const was = host.deps[at];
    if (!deps || !was || deps.some((dep, i) => !Object.is(dep, was[i]))) host.due.push(effect);
    host.deps[at] = deps;
  },
}));
vi.mock('@/lib/observability/client', () => ({ reportTrouble: host.report }));

const VIDEO: ChosenVideo = { videoId: 'dQw4w9WgXcQ', accountId: 'account-1', title: 'A day by the sea', picture: null, seconds: 2776 };
const FILE = new File(['bytes'], 'sea.mp4', { type: 'video/mp4' });

const ask = { find: vi.fn(), checkFile: vi.fn(), onReady: vi.fn(), onKept: vi.fn() };

function render(initial?: FieldState, hasSample = false) {
  host.slot = 0;
  host.effect = 0;
  const hook = useField;
  const out = hook({ ...ask, hasSample, initial });
  for (const effect of host.due.splice(0)) effect();
  return out;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

beforeEach(() => {
  Object.assign(host, { slots: [], deps: [], due: [] });
  host.report.mockReset();
  ask.find.mockReset().mockResolvedValue(ok({ state: 'found', video: VIDEO }));
  ask.checkFile.mockReset().mockResolvedValue(ok({ title: 'A day by the sea' }));
  ask.onReady.mockReset();
  ask.onKept.mockReset();
});

describe('a file given to the field', () => {
  it('is looked for on the channel while no video is chosen', async () => {
    render().giveFile(FILE);
    await settle();

    expect(render().view.kind).toBe('found');
    expect(ask.find).toHaveBeenCalledOnce();
    expect(ask.checkFile).not.toHaveBeenCalled();
  });

  it('is held to the chosen video alone, and never looked for over the channel', async () => {
    render(waitingForFile(VIDEO)).giveFile(FILE);
    expect(render().view).toMatchObject({ kind: 'looking', chosen: VIDEO });
    await settle();

    expect(ask.checkFile).toHaveBeenCalledExactlyOnceWith(VIDEO, { name: 'sea.mp4', sizeBytes: 5, durationMs: null });
    expect(ask.find).not.toHaveBeenCalled();
    expect(render().view).toMatchObject({ kind: 'found', chosen: VIDEO });
    expect(ask.onReady).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'file', file: FILE }));
  });

  it('leaves the chosen video, with the reason, when it is another video’s, and the next file is held to it too', async () => {
    ask.checkFile.mockResolvedValueOnce(fail('clips.err.fileMismatch'));
    render(waitingForFile(VIDEO)).giveFile(FILE);
    await settle();
    expect(render().view).toEqual(waitingForFile(VIDEO, fail('clips.err.fileMismatch')));

    render().giveFile(FILE);
    await settle();
    expect(ask.checkFile).toHaveBeenCalledTimes(2);
    expect(render().view.kind).toBe('found');
  });

  it('takes the place of the one before it, whose answer then changes nothing', async () => {
    let late: (answer: unknown) => void = () => undefined;
    ask.checkFile.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    render(waitingForFile(VIDEO)).giveFile(new File(['other'], 'another.mp4', { type: 'video/mp4' }));
    render().giveFile(FILE);
    await settle();
    late(fail('clips.err.fileMismatch'));
    await settle();

    expect(render().view).toMatchObject({ kind: 'found', file: FILE, chosen: VIDEO });
  });

  it('tells the tracker once when nothing answered, with no word of the file or of the video', async () => {
    ask.checkFile.mockRejectedValue(new Error('offline'));
    render(waitingForFile(VIDEO)).giveFile(FILE);
    await settle();

    expect(render().view).toEqual(waitingForFile(VIDEO, fail('clips.err.engine')));
    expect(host.report).toHaveBeenCalledOnce();
    expect(host.report.mock.calls[0]?.[0]).toBe('source.check');
    expect(JSON.stringify(host.report.mock.calls[0]?.[2])).not.toMatch(/sea|dQw4w9WgXcQ/);
  });

  it('is put down before the video it was held to, and the video after it', async () => {
    render(waitingForFile(VIDEO)).giveFile(FILE);
    await settle();

    render().putDown();
    expect(render().view).toEqual(waitingForFile(VIDEO));
    render().putDown();
    expect(render().view.kind).toBe('idle');
    expect(ask.onKept).toHaveBeenLastCalledWith(null);
  });
});

describe('the sample', () => {
  it('comes and goes with its prop, and never takes a chosen video’s place', () => {
    expect(render(undefined, true).view).toBe(SAMPLE_STATE);
    expect(render(undefined, false).view.kind).toBe('idle');

    Object.assign(host, { slots: [], deps: [], due: [] });
    render(waitingForFile(VIDEO));
    expect(render(waitingForFile(VIDEO), true).view.kind).toBe('chosen');
  });
});
