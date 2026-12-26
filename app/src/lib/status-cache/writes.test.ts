import { afterEach, describe, expect, it } from 'vitest'

import { onDatabaseWrite, toldOfWrite, writtenOrgs, type Written } from './writes'

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER = '99999999-9999-4999-8999-999999999999'
const at = (path: string) => new URL(`http://gateway:8000${path}`)

describe('writtenOrgs', () => {
  it.each([
    ['an update filtered by its organization', 'PATCH', `/rest/v1/workflow_runs?id=eq.x&org_id=eq.${ORG}`, '{"status":"running"}', [ORG]],
    ['a delete filtered by its organization', 'DELETE', `/rest/v1/engine_connections?org_id=eq.${ORG}`, undefined, [ORG]],
    ['an insert of one row', 'POST', '/rest/v1/workflow_installs', JSON.stringify({ org_id: ORG }), [ORG]],
    ['an upsert of rows of two organizations', 'POST', '/rest/v1/workflow_runs', JSON.stringify([{ org_id: ORG }, { org_id: OTHER }, { org_id: ORG }]), [ORG, OTHER]],
    ['a function told its organization', 'POST', '/rest/v1/rpc/ops_report', JSON.stringify({ p_org: ORG }), [ORG]],
    ['a path under a base path', 'PATCH', `/base/rest/v1/managed_servers?org_id=eq.${ORG}`, '{}', [ORG]],
  ])('names the organization of %s', (_what, method, path, body, orgs) => {
    expect(writtenOrgs(method, at(path), body)).toEqual(orgs)
  })

  it.each([
    ['an update by id alone', 'PATCH', '/rest/v1/workflow_runs?id=eq.x', '{"status":"running"}'],
    ['a row with no organization among others', 'POST', '/rest/v1/workflow_runs', JSON.stringify([{ org_id: ORG }, {}])],
    ['a body that is not JSON', 'POST', '/rest/v1/memberships', 'org_id'],
    ['an organization that is no id', 'DELETE', '/rest/v1/memberships?org_id=eq.*', undefined],
    ['a function not told one', 'POST', '/rest/v1/rpc/erase_account', JSON.stringify({ p_account: ORG })],
    ['an organization removed', 'DELETE', `/rest/v1/organizations?id=eq.${ORG}`, undefined],
    ['an account removed', 'DELETE', `/auth/v1/admin/users/${ORG}`, undefined],
  ])('says every organization for %s', (_what, method, path, body) => {
    expect(writtenOrgs(method, at(path), body)).toBe('all')
  })

  it.each([
    ['a read', 'GET', '/rest/v1/workflow_runs'],
    ['a count', 'HEAD', '/rest/v1/memberships'],
    ['a table no dashboard summary holds', 'POST', '/rest/v1/publications'],
    ['a sign-in', 'POST', '/auth/v1/token'],
  ])('says nothing for %s', (_what, method, path) => {
    expect(writtenOrgs(method, at(path), '{}')).toBeNull()
  })
})

describe('toldOfWrite', () => {
  afterEach(() => onDatabaseWrite(null))

  it('tells before the write leaves and again once it was answered', async () => {
    const heard: string[] = []
    onDatabaseWrite(() => heard.push('told'))
    await toldOfWrite('DELETE', at(`/rest/v1/memberships?org_id=eq.${ORG}`), undefined, async () => {
      heard.push('sent')
    })
    expect(heard).toEqual(['told', 'sent', 'told'])
  })

  it('tells again after a write that failed, since it may have happened', async () => {
    const heard: Written[] = []
    onDatabaseWrite((orgs) => heard.push(orgs))
    const lost = toldOfWrite('PATCH', at('/rest/v1/workflow_runs'), '{}', () => Promise.reject(new Error('lost')))
    await expect(lost).rejects.toThrow('lost')
    expect(heard).toEqual(['all', 'all'])
  })

  it('tells a listener that arrived while the write was on its way', async () => {
    const heard: Written[] = []
    await toldOfWrite('POST', at('/rest/v1/memberships'), JSON.stringify({ org_id: ORG }), async () => {
      onDatabaseWrite((orgs) => heard.push(orgs))
    })
    expect(heard).toEqual([[ORG]])
  })

  it('only sends when nobody listens', async () => {
    await expect(toldOfWrite('POST', at('/rest/v1/memberships'), '{', async () => 'answer')).resolves.toBe('answer')
  })
})
