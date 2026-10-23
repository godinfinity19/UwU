import { describe, expect, it } from 'vitest'

import { MEMBER_ROLES, asRole, can, isMemberRole } from './types'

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
