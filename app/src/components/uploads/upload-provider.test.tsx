import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';

import type { uploadSource } from '@/lib/uploads/source-upload';
import { UploadProvider, type Uploads } from './upload-provider';

/**
 * What the holder of a tab's uploads promises whoever is sending a file: the browser asks before the tab closes while
 * bytes are on their way and only then, and another workspace neither goes on sending nor sees them. The repo has no DOM
 * test library, so React's hooks are kept here by hand, as in `use-one-video.test.ts`: `render` calls the provider
 * again until nothing it holds changes, and runs the effects whose dependencies changed, the clean-up of each before it.
 */

type Send = typeof uploadSource;
type Effect = { deps: readonly unknown[]; cleanUp: (() => void) | void };

const host = vi.hoisted(() => ({
  slots: [] as unknown[],
  slot: 0,
  effects: [] as unknown[],
  effect: 0,
  due: [] as Array<() => void>,
  changed: false,
  send: vi.fn(),
}));

vi.mock('react', async (original) => {
  const keep = (at: number, next: unknown): void => {
    if (Object.is(host.slots[at], next)) return;
    host.slots[at] = next;
    host.changed = true;
  };
  return {
    ...(await original<typeof ReactModule>()),
    useState: (initial: unknown) => {
      const at = host.slot++;
      if (!(at in host.slots)) host.slots[at] = initial;
      return [host.slots[at], (next: unknown) => keep(at, next)];
    },
    useReducer: (reducer: (state: unknown, event: unknown) => unknown, initial: unknown) => {
      const at = host.slot++;
      if (!(at in host.slots)) host.slots[at] = initial;
      return [host.slots[at], (event: unknown) => keep(at, reducer(host.slots[at], event))];
    },
    useRef: (initial: unknown) => {
      const at = host.slot++;
      if (!(at in host.slots)) host.slots[at] = { current: initial };
      return host.slots[at];
    },
    useCallback: (callback: unknown) => callback,
    useMemo: (make: () => unknown) => make(),
    useEffect: (effect: () => (() => void) | void, deps: readonly unknown[]) => {
      const at = host.effect++;
      const was = host.effects[at] as Effect | undefined;
      if (was && deps.every((dep, i) => Object.is(dep, was.deps[i]))) return;
      host.due.push(() => {
        was?.cleanUp?.();
        host.effects[at] = { deps, cleanUp: effect() } satisfies Effect;
      });
    },
  };
});
vi.mock('next/navigation', () => ({ usePathname: () => '/workflows/long-to-shorts' }));
vi.mock('@/lib/uploads/source-upload', () => ({ uploadSource: host.send }));

/** What the page has asked the window to hear, as a browser keeps it. */
let listeners: Array<(event: BeforeUnloadEvent) => void> = [];

const render = (scope: string): Uploads => {
  for (;;) {
    host.slot = 0;
    host.effect = 0;
    host.changed = false;
    const provider = UploadProvider;
    const asked = provider({ children: null, scope }) as ReactElement<{ children: ReactElement<{ value: Uploads }> }>;
    for (const effect of host.due.splice(0)) effect();
    if (!host.changed) return asked.props.children.props.value;
  }
};

/** Whether the browser would ask before this tab closes. */
const asksBeforeClosing = (): boolean => {
  const event = { preventDefault: vi.fn(), returnValue: 'untouched' };
  for (const listener of listeners) listener(event as unknown as BeforeUnloadEvent);
  return event.preventDefault.mock.calls.length > 0;
};

const FILE = new File(['a talk'], 'talk.mp4', { type: 'video/mp4' });
/** The signal the sender was handed for the nth upload. */
const signalOf = (upload: number): AbortSignal | undefined => (host.send.mock.calls[upload]?.[2] as Parameters<Send>[2] | undefined)?.signal;

beforeEach(() => {
  host.slots = [];
  host.effects = [];
  host.due = [];
  host.send.mockReset().mockReturnValue(new Promise(() => undefined));
  listeners = [];
  vi.stubGlobal('window', {
    addEventListener: (kind: string, listener: (event: BeforeUnloadEvent) => void) => {
      if (kind === 'beforeunload') listeners.push(listener);
    },
    removeEventListener: (_kind: string, listener: (event: BeforeUnloadEvent) => void) => {
      listeners = listeners.filter((one) => one !== listener);
    },
  });
  return () => vi.unstubAllGlobals();
});

describe('the uploads of a tab', () => {
  it('have the browser ask before the tab closes while a file is being sent, and never otherwise', async () => {
    let end: (value: unknown) => void = () => undefined;
    host.send.mockReturnValue(new Promise((resolve) => (end = resolve)));
    const idle = render('org-1');
    expect(asksBeforeClosing()).toBe(false);

    idle.start('run-1', FILE);
    expect(render('org-1').uploadOf('run-1')?.state).toBe('sending');
    expect(asksBeforeClosing()).toBe(true);

    end({ ok: true });
    await vi.waitFor(() => expect(render('org-1').uploadOf('run-1')?.state).toBe('done'));
    expect(asksBeforeClosing()).toBe(false);
  });

  it('say how each one ended to whoever waits for it', async () => {
    host.send.mockResolvedValueOnce({ ok: false, stop: 'no-room' });

    await expect(render('org-1').start('run-1', FILE)).resolves.toEqual({ ok: false, stop: 'no-room' });
    await expect(render('org-1').start('run-2', FILE, FILE.size + 1)).resolves.toEqual({ ok: false, stop: 'other-file' });
  });

  it('stop and leave with their workspace: nothing of one is sent, listed or held in another', () => {
    render('org-1').start('run-1', FILE);
    const before = render('org-1');
    before.start('run-2', FILE);
    before.show('run-1');
    expect(render('org-1').uploads).toHaveLength(2);
    expect([signalOf(0)?.aborted, signalOf(1)?.aborted]).toEqual([false, false]);

    const other = render('org-2');

    expect([signalOf(0)?.aborted, signalOf(1)?.aborted]).toEqual([true, true]);
    expect(other.uploads).toEqual([]);
    expect(other.shown).toBeNull();
    expect(other.holds('run-1')).toBe(false);
    expect(asksBeforeClosing()).toBe(false);
  });

  it('let go of a run that takes no file any more: sent no further, not listed, not held, and no page kept open for it', () => {
    render('org-1').start('run-1', FILE);
    render('org-1').start('run-2', FILE);

    render('org-1').letGo('run-1');

    const after = render('org-1');
    expect([signalOf(0)?.aborted, signalOf(1)?.aborted]).toEqual([true, false]);
    expect(after.uploads.map(({ runId }) => runId)).toEqual(['run-2']);
    expect(after.holds('run-1')).toBe(false);
    after.letGo('run-2');
    expect(render('org-1').uploads).toEqual([]);
    expect(asksBeforeClosing()).toBe(false);
  });
});
