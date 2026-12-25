import { describe, expect, it } from 'vitest'

import { INTERNAL_VAULT_PATH } from './internal'
import { dispatchVaultReconcile } from './vault-dispatch'

describe('dispatchVaultReconcile', () => {
  it('asks the app for the minute’s step, signed, and fails when the app did', async () => {
    const sent: Request[] = []
    await dispatchVaultReconcile(async (request) => (sent.push(request), new Response('{}')), 'https://dashboard.uwumat9.com', 'token')
    expect(sent[0]?.url).toBe(`https://dashboard.uwumat9.com${INTERNAL_VAULT_PATH}`)
    expect(sent[0]?.headers.get('authorization')).toBe('Bearer token')
    expect(await sent[0]?.json()).toEqual({ op: 'plan' })
    await expect(dispatchVaultReconcile(async () => new Response('no', { status: 503 }), 'https://x.test', 'token')).rejects.toThrow('503')
  })
})
