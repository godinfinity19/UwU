import type { ReactElement, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { findAll, mount, render } from '@/test/hook-host'

import { ConsumerRow } from './vault-consumer'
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
