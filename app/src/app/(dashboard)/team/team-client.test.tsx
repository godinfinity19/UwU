import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Callout } from '@/components/ui/Callout';
import { UndoButton } from '@/components/ui/UndoButton';
import { findAll, mount, render } from '@/test/hook-host';

import { TeamClient } from './team-client';

const answered = vi.hoisted(() => ({ ok: true, lost: false }));
vi.mock('@/lib/observability/client', () => ({ reportTrouble: () => undefined }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/lib/org/actions', () => ({
  changeRole: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
  inviteMember: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
  removeMember: async () => {
    if (answered.lost) throw new TypeError('Failed to fetch');
    return { ok: answered.ok, key: 'err.unexpected' };
  },
  revokeInvite: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
}));

const member = { userId: 'u2', name: 'Nour', email: 'nour@example.com', handle: null, avatarUrl: null, role: 'member', joinedAt: null };
const invite = { id: 'i1', email: 'new@example.com', role: 'member', token: 't', expiresAt: '2027-01-01T00:00:00Z' };
const draw = (): ReactNode =>
  render(() => TeamClient({ org: { id: 'o', name: 'Acme', slug: 'acme', memberCount: 2 } as never, myRole: 'owner', myUserId: 'me', pendingCount: 1, members: [member] as never, invites: [invite] as never }));
const is = (type: unknown) => (element: ReactElement) => element.type === type;

describe('a removal on the team page', () => {
  it.each([true, false])('answers its button whether it was done, for a member and for an invitation: %s', async (ok) => {
    mount();
    answered.ok = ok;
    const buttons = findAll<{ onCommit: () => Promise<boolean> }>(draw(), is(UndoButton));

    expect(buttons).toHaveLength(2);
    for (const button of buttons) await expect(button.props.onCommit()).resolves.toBe(ok);
  });
});

describe('a removal whose request never came back', () => {
  it('answers its button that it was not done, and says no answer came', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    mount();
    answered.lost = true;
    const [remove] = findAll<{ onCommit: () => Promise<boolean> }>(draw(), is(UndoButton));
    await expect(remove?.props.onCommit()).resolves.toBe(false);
    expect(findAll(draw(), (element: ReactElement) => (element.props as { children?: unknown }).children === 'err.unanswered')).toHaveLength(1);
    answered.lost = false;
    vi.unstubAllGlobals();
  });
});

describe('a roster part that could not be read', () => {
  const page = (unread: { names: boolean; invites: boolean }): ReactNode =>
    render(() => TeamClient({ org: { id: 'o', name: 'Acme', slug: 'acme', memberCount: 2 } as never, myRole: 'owner', myUserId: 'me', pendingCount: unread.invites ? null : 1, members: [member] as never, invites: (unread.invites ? [] : [invite]) as never, unread }));
  const said = (drawn: ReactNode): unknown[] => findAll<{ children?: unknown }>(drawn, is(Callout)).map((callout) => callout.props.children);
  const removals = (drawn: ReactNode): number => findAll(drawn, is(UndoButton)).length;

  it('is said in place of its list, and the other list stands', () => {
    mount();
    expect(said(page({ names: true, invites: false }))).toEqual(['team.unread.names']);
    expect(removals(page({ names: true, invites: false }))).toBe(1);
    expect(said(page({ names: false, invites: true }))).toEqual(['team.unread.invites']);
    expect(removals(page({ names: false, invites: true }))).toBe(1);
  });
});
