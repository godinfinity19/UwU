import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { findAll, leave, mount, render } from '@/test/hook-host';

import { UndoButton, type UndoHandle } from './UndoButton';

vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/motion/reduce', () => ({ useReduce: () => true }));

const onCommit = vi.fn();
const told = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability/client', () => ({ reportTrouble: told }));
const handle: { current: UndoHandle | null } = { current: null };
let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  mount();
  onCommit.mockReset().mockResolvedValue(true);
  told.mockReset();
  frames = [];
  vi.stubGlobal('navigator', { platform: 'Linux' });
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  return () => vi.unstubAllGlobals();
});

type Props = Partial<Parameters<typeof UndoButton>[0]>;
const draw = (props: Props = {}): ReactNode => render(() => UndoButton({ ref: handle, label: 'Remove', doneLabel: 'Removed', icon: 'trash', onCommit, ...props }));
const capsule = (tree: ReactNode) => findAll<{ onClick: () => void }>(tree, (element: ReactElement) => 'onClick' in (element.props as object))[0];
/** pressed, and drawn again: the wait has begun */
const arm = (props: Props = {}): void => {
  capsule(draw(props))?.props.onClick();
  draw(props);
};

describe('a wait that its page takes away', () => {
  it('is done then, as it would have been', () => {
    arm();
    leave();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('is not done when the question was answered no in the same event', () => {
    arm();
    handle.current?.undo();
    leave();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('is not done when the button drops it on leaving', () => {
    arm({ dropsOnLeave: true });
    leave();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('is still done after its five seconds when the button drops on leaving', () => {
    arm({ dropsOnLeave: true });
    frames[0]?.(performance.now() + 6000);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});

describe('the button once its work has answered', () => {
  const pressable = (props: Props = {}): unknown => (capsule(draw(props))?.props as { 'aria-disabled'?: boolean } | undefined)?.['aria-disabled'] === undefined;
  const waitOut = async (): Promise<void> => {
    arm();
    frames[0]?.(performance.now() + 6000);
    await Promise.resolve();
    await Promise.resolve();
  };

  it('stays done when it was done', async () => {
    await waitOut();
    expect(pressable()).toBe(false);
  });

  it.each([false, undefined])('is given back when it was not done, to be pressed again: %s', async (answer) => {
    onCommit.mockResolvedValue(answer);
    await waitOut();
    expect(pressable()).toBe(true);
    arm();
    expect(frames).toHaveLength(2);
  });
});

describe('a request that never came back', () => {
  const lost = () => findAll<{ role?: string; children?: ReactNode }>(draw(), (element: ReactElement) => (element.props as { role?: string }).role === 'alert')[0]?.props.children;
  const waitOut = async (): Promise<void> => {
    frames[frames.length - 1]?.(performance.now() + 6000);
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
  };

  beforeEach(() => {
    onCommit.mockRejectedValue(new TypeError('Failed to fetch'));
  });

  it('gives the button back and says no answer came, never that it was done', async () => {
    arm();
    await waitOut();
    expect((capsule(draw())?.props as { 'aria-label'?: string })['aria-label']).toBe('Remove');
    expect(lost()).toBe('err.unanswered');
    expect(told).toHaveBeenCalledWith('action.unanswered', expect.any(TypeError), expect.objectContaining({ action: 'undo' }));
  });

  it('takes its words back when it is pressed again', async () => {
    arm();
    await waitOut();
    arm();
    expect(lost()).toBeUndefined();
  });

  it('is told to the tracker when the page had gone with the wait', async () => {
    arm();
    leave();
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
    expect(told).toHaveBeenCalledTimes(1);
  });
});
