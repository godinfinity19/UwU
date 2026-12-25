import type { ReactElement, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { UndoButton } from '@/components/ui/UndoButton';
import { findAll, mount, render } from '@/test/hook-host';

import { TeamClient } from './team-client';

const answered = vi.hoisted(() => ({ ok: true }));
vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
vi.mock('@/lib/prefs', () => ({ useT: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/lib/org/actions', () => ({
  changeRole: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
  inviteMember: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
  removeMember: async () => ({ ok: answered.ok, key: 'err.unexpected' }),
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
