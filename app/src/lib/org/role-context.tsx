'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { MemberRole } from '@/lib/org/types';

const RoleCtx = createContext<MemberRole | null>(null);

/**
 * The signed-in person's role in the active organization, for the client tree.
 *
 * It decides which controls are SHOWN — by the same `can()` rules the server
 * actions refuse by — so a viewer is not offered a button that can only fail.
 * It decides nothing else: every action checks the role again on the server.
 */
export function RoleProvider({ role, children }: { role: MemberRole; children: ReactNode }) {
  return <RoleCtx.Provider value={role}>{children}</RoleCtx.Provider>;
}

/** Outside a provider there is no session to speak for, so the answer is the most limited role. */
export function useRole(): MemberRole {
  return useContext(RoleCtx) ?? 'viewer';
}
