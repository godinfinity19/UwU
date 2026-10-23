import 'server-only'

import { platformAdminIds } from '@/lib/env'

/**
 * Whether `userId` operates the installation — the only people who may run an
 * operation whose effect crosses organizations, such as re-sealing every
 * stored secret under a new key (ISSUES `SEC-40`).
 *
 * This is deliberately not a role. Roles (`lib/org/types.ts`) describe what a
 * person may do INSIDE one organization, and every account owns one.
 */
export function isPlatformAdmin(userId: string): boolean {
  return platformAdminIds().has(userId.toLowerCase())
}
