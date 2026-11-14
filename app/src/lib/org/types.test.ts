import { describe, expect, it } from 'vitest'

import { MEMBER_ROLES, asRole, can, canInviteAs, canRemoveMember, isMemberRole } from './types'

describe('roles and grants', () => {
  it('gives a viewer nothing and an owner everything an admin has', () => {
    const caps = ['org.invite', 'engines.manage', 'workflows.manage', 'runs.sync', 'servers.request', 'settings.write', 'billing.manage'] as const
    for (const c of caps) {
      expect(can('viewer', c), c).toBe(false)
      if (can('admin', c)) expect(can('owner', c), c).toBe(true)
    }
  })

  it('lets a member install and sync but never connect an engine or spend money', () => {
    expect(can('member', 'workflows.manage')).toBe(true)
    expect(can('member', 'runs.sync')).toBe(true)
    expect(can('member', 'engines.manage')).toBe(false)
    expect(can('member', 'servers.request')).toBe(false)
    expect(can('member', 'billing.manage')).toBe(false)
  })

  it('lets an owner and an admin connect publishing accounts, a member only publish to them, and a viewer neither', () => {
    expect(['owner', 'admin', 'member', 'viewer'].map((role) => can(role as 'owner', 'publishing.manage'))).toEqual([true, true, false, false])
    expect(['owner', 'admin', 'member', 'viewer'].map((role) => can(role as 'owner', 'publishing.post'))).toEqual([true, true, true, false])
  })

  it('keeps org deletion and billing with the owner alone', () => {
    for (const role of MEMBER_ROLES) {
      expect(can(role, 'org.delete')).toBe(role === 'owner')
      expect(can(role, 'billing.manage')).toBe(role === 'owner')
    }
  })

  it('narrows unknown input to member, never upward', () => {
    expect(isMemberRole('owner')).toBe(true)
    expect(isMemberRole('root')).toBe(false)
    expect(isMemberRole(null)).toBe(false)
    expect(asRole('root')).toBe('member')
    expect(asRole('viewer')).toBe('viewer')
  })
})

describe('rules about other people’s roles (SEC-37, SEC-38)', () => {
  it('lets only an owner invite — and so see the link of — an owner', () => {
    expect(canInviteAs('owner', 'owner')).toBe(true)
    expect(canInviteAs('admin', 'owner')).toBe(false)
    for (const role of ['admin', 'member', 'viewer'] as const) {
      expect(canInviteAs('owner', role), role).toBe(true)
      expect(canInviteAs('admin', role), role).toBe(true)
    }
  })

  it('gives members and viewers no invitation at all', () => {
    for (const actor of ['member', 'viewer'] as const) {
      for (const role of MEMBER_ROLES) expect(canInviteAs(actor, role), `${actor}→${role}`).toBe(false)
    }
  })

  it('lets an owner remove anyone and an admin only members and viewers', () => {
    for (const target of MEMBER_ROLES) expect(canRemoveMember('owner', target), target).toBe(true)
    expect(canRemoveMember('admin', 'owner')).toBe(false)
    expect(canRemoveMember('admin', 'admin')).toBe(false)
    expect(canRemoveMember('admin', 'member')).toBe(true)
    expect(canRemoveMember('admin', 'viewer')).toBe(true)
    for (const target of MEMBER_ROLES) {
      expect(canRemoveMember('member', target), target).toBe(false)
      expect(canRemoveMember('viewer', target), target).toBe(false)
    }
  })
})
