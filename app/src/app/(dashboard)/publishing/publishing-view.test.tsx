import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Segmented } from '@/components/ui/Segmented';
import { UndoButton } from '@/components/ui/UndoButton';
import { findAll, mount, render } from '@/test/hook-host';

import { AccountRow } from './manage-dialog';
import { PublishingView } from './publishing-view';

vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, useLocale: () => 'en', usePrefs: () => ({ locale: 'en' }) }));
vi.mock('@/lib/org/role-context', () => ({ useRole: () => 'owner' }));
vi.mock('@/lib/workspace/provider', () => ({ useWorkspace: () => ({ toast: () => undefined }) }));
vi.mock('@/lib/use-work', () => ({ useWork: () => [false, (work: () => Promise<unknown>) => work()] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
const disconnect = vi.hoisted(() => vi.fn());
vi.mock('./actions', () => ({ readAccountLeaving: async () => ({ ok: false, key: 'err.unexpected' }), disconnectAccount: disconnect }));

const account = { id: 'a1', platform: 'tiktok', name: 'My TikTok', handle: null, parentId: null, status: 'connected', unlinked: false } as never;
const draw = (): ReactNode => render(() => AccountRow({ account, pageName: null }));
const is = (type: unknown) => (element: ReactElement) => element.type === type;

describe('the question before a Disconnect', () => {
  it('drops its wait when it is closed: Cancel, Escape or the window’s close', async () => {
    mount();
    findAll<{ onClick: () => void }>(draw(), is(Button))[0]?.props.onClick();
    await vi.waitFor(() => expect(findAll(draw(), is(UndoButton))).toHaveLength(1));

    expect(findAll<{ dropsOnLeave?: boolean }>(draw(), is(UndoButton))[0]?.props.dropsOnLeave).toBe(true);
  });
});

describe('a Disconnect', () => {
  it.each([true, false])('answers its button whether it was done: %s', async (ok) => {
    mount();
    disconnect.mockResolvedValue({ ok, key: 'pub.account.removed' });
    findAll<{ onClick: () => void }>(draw(), is(Button))[0]?.props.onClick();
    await vi.waitFor(() => expect(findAll(draw(), is(UndoButton))).toHaveLength(1));

    await expect(findAll<{ onCommit: () => Promise<boolean> }>(draw(), is(UndoButton))[0]?.props.onCommit()).resolves.toBe(ok);
  });
});

describe('a publishing page whose accounts could not be read', () => {
  const page = (accounts: [] | null): ReactNode => render(() => PublishingView({ accounts, choice: null, outcome: null, signIn: null, availability: {} as never, problem: null }));
  const said = (drawn: ReactNode): unknown[] => findAll<{ children?: unknown }>(drawn, is(Callout)).map((callout) => callout.props.children);

  // the head's button would offer to connect what may well be connected already
  it('offers no connection from its head either', () => {
    mount();
    const offered = (accounts: [] | null): number => {
      const drawn = render(() => PublishingView({ accounts, choice: null, outcome: null, signIn: null, availability: { meta: true } as never, problem: null }));
      const head = findAll(drawn, (element) => 'connected' in (element.props as object))[0] as ReactElement;
      return findAll(render(() => (head.type as (props: unknown) => ReactNode)(head.props)), is(Button)).length;
    };

    expect([offered(null), offered([])]).toEqual([0, 1]);
  });

  it('says so, and offers no list that would read as nothing connected', () => {
    mount();
    expect(findAll(page(null), is(Segmented))).toEqual([]);
    expect(said(page(null))).toContain('pub.unread');
  });

  it('draws the list for a workspace with no account, which is not the same thing', () => {
    mount();
    expect(findAll(page([]), is(Segmented))).toHaveLength(1);
    expect(said(page([]))).not.toContain('pub.unread');
  });
});
