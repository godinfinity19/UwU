import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Button } from '@/components/ui/Button';
import { UndoButton, type UndoHandle } from '@/components/ui/UndoButton';
import { findAll, mount, render } from '@/test/hook-host';

import { WaitingLine } from './clips-publish';

vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, usePrefs: () => ({ locale: 'en' }) }));
vi.mock('@/lib/workspace/provider', () => ({ useWorkspace: () => ({ toast: () => undefined }) }));
vi.mock('@/lib/use-work', () => ({ useWork: () => [false, (work: () => Promise<unknown>) => work()] }));
const cancel = vi.hoisted(() => vi.fn());
vi.mock('./clips-source', () => ({ useClipsSource: () => ({ publishing: { cancel } }) }));
vi.mock('./publish-actions', () => ({}));

beforeEach(mount);

const publication = { id: 'p1', scheduledFor: '2027-01-01T10:00:00Z', status: 'scheduled', error: null } as never;
const draw = (): ReactNode => render(() => WaitingLine({ publication, name: 'My TikTok', mayCancel: true, onCalledOff: () => undefined }));
const is = (type: unknown) => (element: ReactElement) => element.type === type;

describe('"Keep it" beside an armed "Call off"', () => {
  it('takes the wait back before the question closes', () => {
    findAll<{ onClick: () => void }>(draw(), is('button'))[0]?.props.onClick();
    const asked = draw();
    const undo = vi.fn();
    const armed = findAll<{ ref: { current: UndoHandle | null } }>(asked, is(UndoButton))[0];
    if (armed) armed.props.ref.current = { undo };

    findAll<{ onClick: () => void }>(asked, is(Button))[0]?.props.onClick();

    expect(undo).toHaveBeenCalledTimes(1);
  });
});

describe('a "Call off"', () => {
  it('drops its wait when what holds it is closed: closing is a "no" here', () => {
    findAll<{ onClick: () => void }>(draw(), is('button'))[0]?.props.onClick();
    expect(findAll<{ dropsOnLeave?: boolean }>(draw(), is(UndoButton))[0]?.props.dropsOnLeave).toBe(true);
  });

  it.each([true, false])('answers its button whether it was done: %s', async (ok) => {
    cancel.mockResolvedValue(ok ? { ok, value: { publications: [] } } : { ok, key: 'err.unexpected' });
    findAll<{ onClick: () => void }>(draw(), is('button'))[0]?.props.onClick();

    await expect(findAll<{ onCommit: () => Promise<boolean> }>(draw(), is(UndoButton))[0]?.props.onCommit()).resolves.toBe(ok);
  });
});
