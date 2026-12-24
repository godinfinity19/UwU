import { afterEach, describe, expect, it, vi } from 'vitest'

const { told } = vi.hoisted(() => ({ told: [] as unknown[][] }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => 'en' }))
vi.mock('@/app/(auth)/login/login-card', () => ({ LoginCard: () => null }))
vi.mock('@/app/(auth)/_components/AuthBits', () => ({ AuthMascotBadge: () => null }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: vi.fn() }))

const { SetupNotice } = await import('./setup-notice')
const { default: LoginPage } = await import('@/app/(auth)/login/page')

/**
 * An app built without its database (ADR-087, ADR-203): a visitor reads that it is unavailable and nothing more, and
 * whoever runs the installation is told which two variables were not there when it was built.
 */
describe('an app built without its database', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    told.length = 0
  })

  const missing = ['app.setup', expect.stringMatching(/NEXT_PUBLIC_SUPABASE_URL.*NEXT_PUBLIC_SUPABASE_ANON_KEY/), 'error']

  it('is told when the dashboard is opened', async () => {
    const page = JSON.stringify(await SetupNotice())
    expect(told).toEqual([missing])
    expect(page).not.toContain('SUPABASE')
  })

  it('is told when the sign-in page is opened', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '')
    await LoginPage({ searchParams: Promise.resolve({}) })
    expect(told).toEqual([missing])
  })
})
