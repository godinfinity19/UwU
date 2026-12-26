import type { ReactElement, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { findAll, mount, render } from '@/test/hook-host'

import { ConsumerRow } from './vault-consumer'
import { ToolAnswer } from './platform-tool'
import { VaultTool } from './vault-tool'

const revoke = vi.hoisted(() => vi.fn())
vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }))
vi.mock('./vault-actions', () => ({ revokeVaultAction: revoke, showVaultAction: vi.fn(), issueConsumerAction: vi.fn(), issueGrantAction: vi.fn() }))

const standing = { org: 'o1', name: 'Acme', consumers: [{ id: 'c1', name: 'worker', kind: 'service', revoked: false, grants: [] }] }
const draw = (): ReactNode => render(() => VaultTool({ words: {} as never, functions: [], initial: { standing: standing as never } }))
const is = (type: unknown) => (element: ReactElement) => element.type === type

describe('a revocation in the vault', () => {
  it.each([true, false])('answers its button whether it was done: %s', async (ok) => {
    mount()
    revoke.mockResolvedValue({ answer: { ok, text: 'x' } })
    const row = findAll<{ onRevoke: (kind: 'consumer', id: string) => Promise<boolean> }>(draw(), is(ConsumerRow))[0]

    await expect(row?.props.onRevoke('consumer', 'c1')).resolves.toBe(ok)
  })
})

describe('a revocation that got no answer', () => {
  it('lets its button go, and the card says so', async () => {
    mount()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('document', { activeElement: null, body: {} })
    revoke.mockRejectedValue(new TypeError('Failed to fetch'))
    const words = { unanswered: 'No answer came.' } as never
    const again = (): ReactNode => render(() => VaultTool({ words, functions: [], initial: { standing: standing as never } }))
    const row = findAll<{ onRevoke: (kind: 'consumer', id: string) => Promise<boolean> }>(again(), is(ConsumerRow))[0]

    await expect(row?.props.onRevoke('consumer', 'c1')).resolves.toBe(false)
    expect(findAll<{ answer: unknown }>(again(), is(ToolAnswer))[0]?.props.answer).toEqual({ ok: false, text: 'No answer came.' })
  })
})
