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
  /** connect or remove an account clips are published to — hands the platform its token (ADR-108) */
  | 'publishing.manage'
  /** publish a clip to a connected account — speaks in public for the organization */
  | 'publishing.post'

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
    'publishing.manage',
    'publishing.post',
  ],
  admin: [
    'org.invite',
    'org.removeMember',
    'engines.manage',
    'workflows.manage',
    'runs.sync',
    'servers.request',
    'settings.write',
    'publishing.manage',
    'publishing.post',
  ],
  member: ['workflows.manage', 'runs.sync', 'publishing.post'],
  viewer: [],
}

export function can(role: MemberRole, capability: Capability): boolean {
  return GRANTS[role].includes(capability)
}

/**
 * Rules about OTHER people's roles — what a capability alone cannot say.
 * `org.invite` and `org.removeMember` are granted to admins, but an admin who
 * could invite an owner, see an owner invitation's link, or remove an owner
 * could make themselves one (ISSUES `SEC-37`, `SEC-38`). The ladder below is
 * the whole rule; the server actions and the team page both read it.
 */
const RANK: Record<MemberRole, number> = { owner: 3, admin: 2, member: 1, viewer: 0 }

/** May `actor` create — and so see the link of, or revoke — an invitation carrying `role`? */
export function canInviteAs(actor: MemberRole, role: MemberRole): boolean {
  if (!can(actor, 'org.invite')) return false
  return actor === 'owner' || RANK[role] < RANK.owner
}

/** May `actor` remove a member who holds `target`? Owners anyone; admins only members and viewers. */
export function canRemoveMember(actor: MemberRole, target: MemberRole): boolean {
  if (!can(actor, 'org.removeMember')) return false
  return actor === 'owner' || RANK[target] < RANK.admin
}

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === 'string' && (MEMBER_ROLES as readonly string[]).includes(value)
}

/** Unknown or malformed → the least-privileged writing role, never a guess upward. */
export function asRole(value: unknown): MemberRole {
  return isMemberRole(value) ? value : 'member'
}
