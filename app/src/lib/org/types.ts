/**
 * The tenancy vocabulary — types and the capability table, with **zero I/O**.
 *
 * This file exists because `lib/org/active.ts` carries `import 'server-only'`
 * (it reads cookies and holds the service-role client), and the switcher, the
 * sidebar card and the team page are all client components that need the same
 * types and the same answer to "may this role do that". Importing the server
 * module from a client component is a build error; duplicating the capability
 * table would be worse — the UI would hide a control the server still allows, or
 * show one it refuses, and the two would drift apart silently.
 *
 * So the rule is: **the grants live here, and the server imports them.** One
 * table, both sides.
 */

export type MemberRole = 'owner' | 'admin' | 'member' | 'viewer'

export const MEMBER_ROLES: readonly MemberRole[] = ['owner', 'admin', 'member', 'viewer']

export const ROLE_LABEL_AR: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
}

export type OrgSummary = {
  id: string
  name: string
  /** the agency's custom identifier — unique, url-safe, lower-case */
  slug: string
  avatarUrl: string | null
  role: MemberRole
  memberCount: number
}

export type Capability =
  | 'org.rename'
  | 'org.delete'
  | 'org.invite'
  | 'org.removeMember'
  | 'org.changeRole'
  | 'billing.manage'
  /** connect, re-test or remove an engine — hands the platform a credential and a host */
  | 'engines.manage'
  /** install, pause or remove a workflow on a connected engine */
  | 'workflows.manage'
  /** pull run history from an engine into the workspace */
  | 'runs.sync'
  /** ask for a managed server — spends the customer's money (ADR-056) */
  | 'servers.request'
  | 'settings.write'

/**
 * Named capabilities rather than `role === 'owner'` scattered through the app.
 *
 * A named capability survives a role being added: `admin` did not exist before
 * migration 0013, and `org.invite` did not have to change when it arrived. A
 * comparison against a literal role would have had to be found and edited in
 * every file that made it.
 */
const GRANTS: Record<MemberRole, readonly Capability[]> = {
  owner: [
    'org.rename',
    'org.delete',
    'org.invite',
    'org.removeMember',
    'org.changeRole',
    'billing.manage',
    'engines.manage',
    'workflows.manage',
    'runs.sync',
    'servers.request',
    'settings.write',
  ],
  admin: ['org.invite', 'org.removeMember', 'engines.manage', 'workflows.manage', 'runs.sync', 'servers.request', 'settings.write'],
  member: ['workflows.manage', 'runs.sync'],
  viewer: [],
}

export function can(role: MemberRole, capability: Capability): boolean {
  return GRANTS[role].includes(capability)
}

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === 'string' && (MEMBER_ROLES as readonly string[]).includes(value)
}

/** Unknown or malformed → the least-privileged writing role, never a guess upward. */
export function asRole(value: unknown): MemberRole {
  return isMemberRole(value) ? value : 'member'
}
