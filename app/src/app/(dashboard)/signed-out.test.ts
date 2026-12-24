import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * A visitor with no session, page by page. The layout sends them to the sign-in page, but Next runs a page beside its
 * layout, not after it: what the page throws reaches the error tracker although the visitor only saw the redirect
 * (ISSUES `BUG-42`). So a page meets the missing session itself.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const PAGES = readdirSync(HERE, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('page.tsx'))
  .sort()

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }))

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }))

/** Where Next is sent when a page leaves by `redirect` or `notFound`; null when the page answered something to draw. */
async function leavesTo(file: string): Promise<string | null> {
  const page = (await import(/* @vite-ignore */ join(HERE, file))) as { default: (props: object) => unknown }
  try {
    await page.default({ params: Promise.resolve({}), searchParams: Promise.resolve({}) })
    return null
  } catch (error) {
    const digest = (error as { digest?: unknown }).digest
    if (typeof digest === 'string' && digest.startsWith('NEXT_')) return digest
    throw error
  }
}

beforeEach(() => {
  state.db = fakeDatabase()
  state.db.user = null
})

describe('a dashboard page and a visitor with no session', () => {
  it.each(PAGES)('%s reports no error', async (file) => {
    await expect(leavesTo(file)).resolves.not.toThrow()
  })

  it.each(['team/page.tsx', 'settings/page.tsx'])('%s sends them to the sign-in page', async (file) => {
    expect(await leavesTo(file)).toContain(';/login;')
  })
})
