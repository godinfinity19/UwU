import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import { fail, ok } from '@/lib/action-result';

import { READ_LIMIT_MS } from '../follow-reads';

import { READ_EVERY_MS, useGoogleWay } from './use-google-way';

/**
 * How the page reads what waits for Google (ADR-169): over its own route with a time limit, so a read that hangs holds
 * nothing of the page, and a failure it handles is told to the tracker. React's hooks are kept here by hand, as in
 * `use-one-video.test.ts`.
 */

const host = vi.hoisted(() => ({
  slots: [] as unknown[],
  slot: 0,
  deps: [] as (readonly unknown[])[],
  effect: 0,
  due: [] as Array<() => void | (() => void)>,
  ends: [] as Array<() => void>,
  source: { google: { read: vi.fn(), stop: vi.fn() } },
  told: vi.fn(),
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
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => void | (() => void), deps: readonly unknown[]) => {
    const at = host.effect++;
    const was = host.deps[at];
    if (!was || deps.some((dep, i) => !Object.is(dep, was[i]))) host.due.push(effect);
    host.deps[at] = deps;
  },
}));
vi.mock('../clips-source', () => ({ useClipsSource: () => host.source }));
vi.mock('@/lib/templates/content-repost/open-doors', () => ({ useDoorOpen: () => () => true }));
vi.mock('@/lib/observability/client', () => ({ reportTrouble: host.told }));

const VIEW = { grants: [], waits: [{ jobId: 'j', title: 'Opening day', picture: '/p', standing: { kind: 'soon', until: null } }] };

const render = () => {
  host.slot = 0;
  host.effect = 0;
  const hook = useGoogleWay;
  const out = hook(0);
  for (const effect of host.due.splice(0)) {
    const end = effect();
    if (end) host.ends.push(end);
  }
  return out;
};
const settle = () => vi.advanceTimersByTimeAsync(0);
const signalOf = (call: number): AbortSignal => host.source.google.read.mock.calls[call]![0] as AbortSignal;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(host, { slots: [], deps: [], due: [], ends: [] });
  host.source.google.read.mockReset().mockResolvedValue(ok(VIEW));
  host.source.google.stop.mockReset();
  host.told.mockReset();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { visibilityState: 'visible' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the read of what waits for Google', () => {
  it('gives a read a time limit, and keeps what it had when one hangs', async () => {
    render();
    await settle();
    expect(render().view).toEqual(VIEW);
    host.source.google.read.mockImplementation((signal: AbortSignal) => new Promise((_, give) => signal.addEventListener('abort', () => give(signal.reason))));

    await vi.advanceTimersByTimeAsync(READ_EVERY_MS);
    render();
    expect(signalOf(1).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);

    expect(signalOf(1).aborted).toBe(true);
    expect(render().view).toEqual(VIEW);
    expect(host.told).toHaveBeenCalledWith('google.read', expect.anything());
  });

  it('gives up a read the page left, and tells nobody of it', async () => {
    host.source.google.read.mockImplementation((signal: AbortSignal) => new Promise((_, give) => signal.addEventListener('abort', () => give(signal.reason))));
    render();
    for (const end of host.ends.splice(0)) end();
    await settle();
    expect(signalOf(0).aborted).toBe(true);
    expect(host.told).not.toHaveBeenCalled();
  });

  it('tells the tracker of an end that failed with no answer, and says so to the person', async () => {
    const lost = new Error('lost');
    host.source.google.stop.mockRejectedValue(lost);
    expect(await render().stop('UC')).toEqual(fail('clips.err.engine'));
    expect(host.told).toHaveBeenCalledWith('google.stop', lost);
  });
});
