import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isolate } from '@/lib/text'
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase'

/**
 * The installation's tools act on every organization at once, so they belong
 * to whoever operates the installation, never to a role: every signup owns an
 * organization (ISSUES `SEC-40`). The allowlist is read from the real env
 * module; only the rotation and the provider are stand-ins. The answers are
 * finished sentences (ADR-087), so the tests read them as the administrator
 * would.
 */

const ADMIN_ID = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const OWNER_OF_AN_ORG = '00000000-0000-4000-8000-000000000001'

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  rotate: vi.fn(),
  probe: vi.fn(),
  builtWith: [] as unknown[],
  locale: 'en' as 'en' | 'ar',
  plan: vi.fn(),
  erase: vi.fn(),
  endReview: vi.fn(),
  tellStop: vi.fn(),
  told: [] as unknown[][],
}))

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }))
vi.mock('@/lib/locale-server', () => ({ readLocale: async () => state.locale }))
vi.mock('@/lib/crypto/rotate', () => ({ rotateEncryptedColumns: state.rotate }))
vi.mock('@/lib/ops/review', () => ({ endReview: state.endReview, STARTS_MAX: 500 }))
vi.mock('@/lib/ops/stops', () => ({ tellStop: state.tellStop }))
vi.mock('@/lib/org/erasure', () => ({ planErasure: state.plan, eraseAccount: state.erase }))
vi.mock('@/lib/contabo/adapter', () => ({
  contaboHosting: (credentials: unknown) => {
    state.builtWith.push(credentials)
    return { probe: state.probe }
  },
}))

const { checkHostingProviderAction, endReviewAction, eraseAccountAction, planAccountErasureAction, rotateEncryptionKeyAction, tellStopAction } = await import('./actions')
const press = () => rotateEncryptionKeyAction(null, new FormData())
const check = () => checkHostingProviderAction(null, new FormData())

const NOT_ADMIN = { ok: false, text: 'Only platform administrators can use this tool.' }
const SIGN_IN = { ok: false, text: 'Sign in again to use this tool.' }

beforeEach(() => {
  state.db = fakeDatabase()
  state.locale = 'en'
  state.told = []
  state.rotate.mockReset()
  state.rotate.mockResolvedValue({ scanned: 4, rewritten: 3, alreadyCurrent: 1, unsettled: 0, passedOver: 0, failures: [], activeKeyId: 'k2', previousKeyConfigured: true })
  vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ADMIN_ID.toUpperCase())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('rotateEncryptionKeyAction', () => {
  it('refuses an organization’s owner — every account owns one', async () => {
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await press()).toEqual(NOT_ADMIN)
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('refuses everybody when no administrator is configured, and asks a stranger to sign in', async () => {
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await press()).toEqual(SIGN_IN)
    expect(state.rotate).not.toHaveBeenCalled()
  })

  it('runs for a platform administrator and says the last step is still theirs', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await press()).toEqual({
      ok: true,
      text: 'Re-sealed 3 of 4 values with key “k2”. Remove the previous key now: until you do, it still opens everything.',
    })
    expect(state.rotate).toHaveBeenCalledOnce()
  })

  it('reports a partial pass as a failure, with the counts, and tells which tables it stopped in', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    state.db.user = { id: ADMIN_ID }
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 2, alreadyCurrent: 0, unsettled: 0, passedOver: 0, failures: [{ table: 'org_secrets', id: 'x', column: 'value_ciphertext', reason: 'no key opens it' }], activeKeyId: 'k2', previousKeyConfigured: true })
    const answer = await press()
    expect(answer.ok).toBe(false)
    expect(answer.text).toMatch(/^Re-sealed 2\. 1 could not be opened/)
    expect(state.told).toEqual([['keys.rotation', expect.stringMatching(/1 .*org_secrets/), 'error', { why: 'partial' }]])
  })

  it('never says the previous key may go while a value kept changing', async () => {
    state.db.user = { id: ADMIN_ID }
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 3, alreadyCurrent: 0, unsettled: 1, passedOver: 0, failures: [], activeKeyId: 'k2', previousKeyConfigured: true })
    expect(await press()).toEqual({ ok: false, text: '1 changed every time they were written and were left as they were. Run this again, and keep the previous key until nothing is left over.' })
    expect(state.told).toEqual([['keys.rotation', expect.stringMatching(/1 kept changing/), 'warning', { why: 'moving' }]])
  })

  it('says what was passed over beside whatever else it answers', async () => {
    state.db.user = { id: ADMIN_ID }
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 0, alreadyCurrent: 4, unsettled: 0, passedOver: 1, failures: [], activeKeyId: 'k2', previousKeyConfigured: false })
    expect(await press()).toEqual({ ok: true, text: 'Nothing to re-seal: all 4 values already use key “k2”. Passed over, sealed to the new server and not to this key: 1.' })
  })

  it('answers a pass that broke, and tells what broke', async () => {
    state.db.user = { id: ADMIN_ID }
    const broke = new Error('database unreachable')
    state.rotate.mockRejectedValue(broke)
    expect((await press()).ok).toBe(false)
    expect(state.told).toEqual([['keys.rotation', expect.any(String), 'error', { why: 'thrown' }, { cause: broke }]])
  })

  it('answers in the administrator’s language', async () => {
    state.db.user = { id: ADMIN_ID }
    state.locale = 'ar'
    state.rotate.mockResolvedValue({ scanned: 4, rewritten: 0, alreadyCurrent: 4, unsettled: 0, passedOver: 0, failures: [], activeKeyId: 'k2', previousKeyConfigured: false })
    expect(await press()).toEqual({ ok: true, text: 'لا شيء لإعادة ختمه: كل القيم (4) تستخدم المفتاح «k2» أصلًا.' })
  })
})

describe('checkHostingProviderAction', () => {
  const CONTABO = { CONTABO_CLIENT_ID: 'cid', CONTABO_CLIENT_SECRET: 'secret', CONTABO_API_USER: 'ops@example.com', CONTABO_API_PASSWORD: 'pw' }
  const setContabo = (values: Partial<typeof CONTABO>) => {
    for (const [name, value] of Object.entries({ ...Object.fromEntries(Object.keys(CONTABO).map((k) => [k, ''])), ...values })) vi.stubEnv(name, value)
  }

  beforeEach(() => {
    state.probe.mockReset()
    state.builtWith = []
  })

  it('refuses everybody but a platform administrator, before reading a credential', async () => {
    setContabo(CONTABO)
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await check()).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await check()).toEqual(SIGN_IN)
    expect(state.builtWith).toEqual([])
    expect(state.probe).not.toHaveBeenCalled()
  })

  it('names the secrets that are missing instead of calling the provider with half of them', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo({ CONTABO_CLIENT_ID: 'cid', CONTABO_API_USER: 'ops@example.com' })
    expect(await check()).toEqual({ ok: false, text: `Not set yet: ${isolate('CONTABO_CLIENT_SECRET · CONTABO_API_PASSWORD')}.` })
    expect(state.probe).not.toHaveBeenCalled()
  })

  it('checks with the four secrets and says how many servers the account holds, in the plural the language wants', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo(CONTABO)
    state.probe.mockResolvedValue({ ok: true, value: { servers: 2 } })
    expect(await check()).toEqual({ ok: true, text: 'Contabo accepted the credentials. The account holds 2 servers.' })
    expect(state.builtWith).toEqual([{ clientId: 'cid', clientSecret: 'secret', apiUser: 'ops@example.com', apiPassword: 'pw' }])
    state.locale = 'ar'
    expect(await check()).toEqual({ ok: true, text: 'قبلت Contabo بيانات الدخول. في الحساب خادمان.' })
    state.probe.mockResolvedValue({ ok: true, value: { servers: 0 } })
    expect(await check()).toEqual({ ok: true, text: 'قبلت Contabo بيانات الدخول. لا خوادم في الحساب بعد.' })
  })

  it('says what the provider refused, in words the administrator can act on', async () => {
    state.db.user = { id: ADMIN_ID }
    setContabo(CONTABO)
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'unauthorized' } })
    expect((await check()).text).toMatch(/^Contabo refused the credentials\./)
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } })
    expect(await check()).toEqual({ ok: false, text: `Could not reach Contabo: ${isolate('fetch failed')}` })
    state.probe.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 503, detail: '' } })
    expect(await check()).toEqual({ ok: false, text: `Contabo did not confirm the connection. It said: ${isolate('HTTP 503')}` })
  })
})

describe('the account erasure', () => {
  const ACCOUNT = '22222222-2222-4222-8222-222222222222'
  const STUDIO = '33333333-3333-4333-8333-333333333333'
  const SHOP = '44444444-4444-4444-8444-444444444444'
  const JOB = '55555555-5555-4555-8555-555555555555'
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  const NOTHING_OUTSIDE = { exportGrants: 0, publishing: 0, engines: 0, clipFiles: 0, servers: 0 }
  const STUDIO_ROW = { id: STUDIO, name: 'Amira Studio', fate: 'erase', connected: { exportGrants: 1, publishing: 2, engines: 1, clipFiles: 140, servers: 0 } }
  const SHOP_ROW = { id: SHOP, name: 'Hassan Trading', fate: 'leave', connected: { exportGrants: 1 } }

  const planOf = (organizations: unknown[], account = ACCOUNT) => ({ account: { id: account, email: 'amira@example.com' }, organizations })
  const ask = (words?: string) => {
    const form = new FormData()
    if (words !== undefined) form.set('who', words)
    return planAccountErasureAction(null, form)
  }
  const said = (text: string) => ({ kind: 'said', answer: { ok: false, text } })
  const viewOf = async (words = 'amira@example.com') => {
    const answer = await ask(words)
    if (answer.kind !== 'plan') throw new Error(`no plan: ${JSON.stringify(answer)}`)
    return answer.view
  }
  const confirm = (account: string | Blob, erase: Array<string | Blob>) => {
    const form = new FormData()
    form.set('account', account)
    for (const id of erase) form.append('erase', id)
    return eraseAccountAction(null, form)
  }

  beforeEach(() => {
    state.plan.mockReset()
    state.erase.mockReset()
    state.db.user = { id: ADMIN_ID }
  })

  describe('planAccountErasureAction', () => {
    it('refuses everybody but a platform administrator, before reading a plan', async () => {
      state.db.user = { id: OWNER_OF_AN_ORG }
      expect(await ask('amira@example.com')).toEqual({ kind: 'said', answer: NOT_ADMIN })
      state.db.user = null
      expect(await ask('amira@example.com')).toEqual({ kind: 'said', answer: SIGN_IN })
      expect(state.plan).not.toHaveBeenCalled()
    })

    it('asks for an email or an id before it reads anything', async () => {
      const asked = said('Type the email the person signed up with, or their account id.')
      expect(await ask('   ')).toEqual(asked)
      expect(await ask()).toEqual(asked)
      expect(state.plan).not.toHaveBeenCalled()
    })

    it('says why no plan was read', async () => {
      state.plan.mockResolvedValueOnce({ unplanned: 'no-account' })
      expect(await ask('nobody@example.com')).toEqual(said('No account has that email or id.'))
      state.plan.mockResolvedValueOnce({ unplanned: 'two-accounts' })
      expect(await ask('twice@example.com')).toEqual(said('Two accounts signed up with that email. Type the account id instead.'))
      state.plan.mockResolvedValueOnce({ unplanned: 'unread' })
      expect(await ask('amira@example.com')).toEqual(said('The plan could not be read, and nothing was changed. Try again in a minute.'))
    })

    it('shows what becomes of each organization, what goes first, and what holding the button does', async () => {
      state.plan.mockResolvedValue(planOf([STUDIO_ROW, SHOP_ROW, { id: '66666666-6666-4666-8666-666666666666', name: '', fate: 'erase', connected: NOTHING_OUTSIDE }]))

      const view = await viewOf('  amira@example.com ')

      expect(state.plan).toHaveBeenCalledWith('amira@example.com')
      expect(view).toEqual({
        read: expect.stringMatching(UUID),
        account: { id: ACCOUNT, email: 'amira@example.com' },
        rows: [
          {
            id: STUDIO,
            name: 'Amira Studio',
            fate: 'erase',
            label: 'Erased',
            line: 'The account is its only member, so it is erased with everything in it.',
            outside: [
              { label: 'Consents to export from Google', count: 1 },
              { label: 'Publishing accounts', count: 2 },
              { label: 'Engines', count: 1 },
              { label: 'Clip files', count: 140 },
            ],
          },
          { id: SHOP, name: 'Hassan Trading', fate: 'leave', label: 'Stays', line: 'It has other members, so it stays and the account leaves it.', outside: [{ label: 'Consents to export from Google', count: 1 }] },
          {
            id: '66666666-6666-4666-8666-666666666666',
            name: 'An organization without a name',
            fate: 'erase',
            label: 'Erased',
            line: 'The account is its only member, so it is erased with everything in it.',
            outside: [],
          },
        ],
        verdict:
          'Holding the button disconnects and deletes what is listed, erases the organizations marked “Erased”, then erases the account. This cannot be undone.',
        canErase: true,
        erase: [STUDIO, '66666666-6666-4666-8666-666666666666'],
      })
    })

    it('reads a new plan each time, so a confirmation belongs to one reading', async () => {
      state.plan.mockResolvedValue(planOf([SHOP_ROW]))
      expect((await viewOf()).read).not.toBe((await viewOf()).read)
    })

    it('says what holding the button does for an account that erases no organization, or belongs to none', async () => {
      state.plan.mockResolvedValue(planOf([SHOP_ROW]))
      expect(await viewOf()).toMatchObject({
        verdict: 'Holding the button takes the account out of its organizations, then erases it. This cannot be undone.',
        canErase: true,
        erase: [],
      })
      state.plan.mockResolvedValue(planOf([]))
      expect(await viewOf()).toMatchObject({
        verdict: 'The account belongs to no organization. Holding the button erases it. This cannot be undone.',
        canErase: true,
        erase: [],
      })
    })

    it.each([
      ['an organization refuses, first of all', [STUDIO_ROW, { ...SHOP_ROW, fate: 'held' }, { ...SHOP_ROW, id: ACCOUNT, fate: 'refuse' }], 'This account cannot be erased yet: it is the last owner of an organization other people use.'],
      ['an organization is held', [STUDIO_ROW, { ...SHOP_ROW, fate: 'held' }], 'This account cannot be erased yet: an organization of it keeps records the platform holds for good.'],
      ['a server of an organization to erase still runs', [{ ...STUDIO_ROW, connected: { ...NOTHING_OUTSIDE, servers: 1 } }], 'This account cannot be erased yet: a server of an organization to erase is still running.'],
    ])('offers no erasure while %s', async (_case, organizations, verdict) => {
      state.plan.mockResolvedValue(planOf(organizations))
      expect(await viewOf()).toMatchObject({ verdict, canErase: false })
    })

    it('lists a running server among what an organization still holds', async () => {
      state.plan.mockResolvedValue(planOf([{ ...STUDIO_ROW, connected: { ...NOTHING_OUTSIDE, servers: 1 } }]))
      expect((await viewOf()).rows[0]?.outside).toEqual([{ label: 'Servers still running', count: 1 }])
    })

    it.each([
      ['as Auth writes it', ADMIN_ID],
      ['in capitals', ADMIN_ID.toUpperCase()],
    ])('offers no erasure of the administrator’s own account, whatever its plan, its id %s', async (_spelling, id) => {
      state.plan.mockResolvedValue(planOf([SHOP_ROW], id))
      expect(await viewOf()).toMatchObject({ verdict: 'This is your own account. Another platform administrator must erase it.', canErase: false })
    })

    it('reads the plan in the administrator’s language', async () => {
      state.locale = 'ar'
      state.plan.mockResolvedValue(planOf([STUDIO_ROW, SHOP_ROW]))
      expect(await viewOf()).toMatchObject({
        rows: [
          { label: 'تُمسح', line: 'الحساب عضوها الوحيد، فتُمسح بكل ما فيها.', outside: [{ label: 'موافقات التصدير من Google', count: 1 }, { label: 'حسابات النشر', count: 2 }, { label: 'المحرّكات', count: 1 }, { label: 'ملفات المقاطع', count: 140 }] },
          { label: 'تبقى', line: 'فيها أعضاء آخرون، فتبقى ويخرج الحساب منها.' },
        ],
        verdict: 'الضغط المطوّل على الزر يفصل ما في القائمة ويحذفه، ثم يمسح المؤسسات المعلَّمة «تُمسح»، ثم يمسح الحساب. لا يمكن التراجع عن ذلك.',
      })
    })
  })

  describe('eraseAccountAction', () => {
    const inLog = `In the log, this run is ${isolate(JOB)}.`

    it('refuses everybody but a platform administrator, before erasing anything', async () => {
      state.db.user = { id: OWNER_OF_AN_ORG }
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual(NOT_ADMIN)
      state.db.user = null
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual(SIGN_IN)
      expect(state.erase).not.toHaveBeenCalled()
    })

    it('erases the plan it was shown, and names the administrator who asked', async () => {
      state.erase.mockResolvedValue({ job: JOB, kind: 'erased', erased: 1, left: 1 })
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual({ ok: true, text: `Erased. Organizations erased: 1. Organizations the account left: 1. ${inLog}` })
      expect(state.erase).toHaveBeenCalledWith({ account: ACCOUNT, erase: [STUDIO], by: ADMIN_ID })
    })

    it('erases nothing on a confirmation that is not words', async () => {
      const unreadable = { ok: false, text: 'The confirmed plan could not be read. Show the plan again before you erase.' }
      expect(await confirm(new Blob(['x']), [STUDIO])).toEqual(unreadable)
      expect(await confirm(ACCOUNT, [STUDIO, new Blob(['x'])])).toEqual(unreadable)
      expect(await eraseAccountAction(null, new FormData())).toEqual(unreadable)
      expect(state.erase).not.toHaveBeenCalled()
    })

    it('refuses to erase the administrator’s own account, however its id is written', async () => {
      const own = { ok: false, text: 'This is your own account. Another platform administrator must erase it.' }
      expect(await confirm(ADMIN_ID, [])).toEqual(own)
      expect(await confirm(` ${ADMIN_ID.toUpperCase()} `, [])).toEqual(own)
      expect(state.erase).not.toHaveBeenCalled()
    })

    it.each([
      ['refused', 'Stopped: the account is now the last owner of an organization other people use. Show the plan again once one of them is an owner.'],
      ['held', 'Stopped: an organization of the account keeps records the platform holds for good.'],
      ['changed', 'Stopped: the plan changed after you read it. Show the plan again before you erase.'],
      ['servers', 'Stopped: a server of an organization to erase is still running.'],
    ])('says what stopped it when it is %s', async (why, text) => {
      state.erase.mockResolvedValue({ job: JOB, kind: 'stopped', why })
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual({ ok: false, text: `${text} ${inLog}` })
    })

    it.each([
      ['plan', 'reading the plan'],
      ['exports', 'ending consents to export from Google'],
      ['publishing', 'disconnecting publishing accounts'],
      ['engines', 'removing engines'],
      ['clip-files', 'deleting clip files'],
      ['database', 'erasing the organizations'],
      ['account', 'deleting the account'],
    ])('says a run that failed at %s goes on from what is left once the plan is shown again', async (step, words) => {
      state.erase.mockResolvedValue({ job: JOB, kind: 'failed', step })
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual({
        ok: false,
        text: `It stopped while ${words} and did not finish. What was disconnected or deleted stays so. Show the plan again and hold the button: it goes on from what is left. ${inLog}`,
      })
    })

    it('answers in the administrator’s language', async () => {
      state.locale = 'ar'
      state.erase.mockResolvedValue({ job: JOB, kind: 'erased', erased: 2, left: 0 })
      expect(await confirm(ACCOUNT, [STUDIO])).toEqual({
        ok: true,
        text: `تمّ المسح. المؤسسات الممسوحة: 2. المؤسسات التي خرج منها الحساب: 0. رقم هذه العملية في السجل: ${isolate(JOB)}.`,
      })
    })
  })
})

describe('endReviewAction', () => {
  const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11'
  const ORG = '11111111-1111-4111-8111-111111111111'
  const TICKETS = ['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002']
  const form = (over: Record<string, string> = {}, starts: readonly string[] = TICKETS): FormData => {
    const sent = new FormData()
    for (const [name, value] of Object.entries({ server: SERVER, org: ORG, revision: '3', ...over })) sent.set(name, value)
    for (const start of starts) sent.append('start', start)
    return sent
  }
  beforeEach(() => {
    state.endReview.mockReset()
    state.endReview.mockResolvedValue('written')
  })

  it('refuses an organization’s owner and a stranger, and lets go of nothing', async () => {
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await endReviewAction(null, form())).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await endReviewAction(null, form())).toEqual(SIGN_IN)
    expect(state.endReview).not.toHaveBeenCalled()
  })

  it('ends the review shown, in the name of the administrator who is signed in and nobody else', async () => {
    state.db.user = { id: ADMIN_ID }
    const answer = await endReviewAction(null, form({ by: OWNER_OF_AN_ORG }))
    expect(answer).toMatchObject({ ok: true, text: expect.stringMatching(/^Saved\./) })
    expect(state.endReview.mock.calls).toEqual([[{ serverId: SERVER, orgId: ORG, revision: 3, starts: TICKETS, by: ADMIN_ID }]])
  })

  it('says so when the handover moved on, or when nothing was written down', async () => {
    state.db.user = { id: ADMIN_ID }
    state.endReview.mockResolvedValue('stale')
    expect(await endReviewAction(null, form())).toMatchObject({ ok: false, text: expect.stringMatching(/changed after the page opened/) })
    state.endReview.mockResolvedValue(null)
    expect(await endReviewAction(null, form())).toMatchObject({ ok: false, text: expect.stringMatching(/could not be saved/) })
  })

  it('ends a review of no post, which waits for a silent engine alone', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await endReviewAction(null, form({}, []))).toMatchObject({ ok: true })
    expect(state.endReview.mock.calls[0]?.[0]).toMatchObject({ starts: [] })
  })

  it('takes no form it cannot read: a word that is not an id, a revision that is none, too many posts', async () => {
    state.db.user = { id: ADMIN_ID }
    const many = Array.from({ length: 501 }, () => TICKETS[0] ?? '')
    for (const unread of [form({ server: 'all' }), form({ org: '' }), form({ revision: '-1' }), form({ revision: '3.5' }), form({ revision: '' }), form({}, ['all']), form({}, many)]) {
      expect(await endReviewAction(null, unread)).toMatchObject({ ok: false, text: expect.stringMatching(/could not be read/) })
    }
    expect(state.endReview).not.toHaveBeenCalled()
  })
})

describe('tellStopAction', () => {
  const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11'
  const ORG = '11111111-1111-4111-8111-111111111111'
  const form = (over: Record<string, string> = {}): FormData => {
    const sent = new FormData()
    for (const [name, value] of Object.entries({ server: SERVER, org: ORG, revision: '9', step: 'rebuilding', ...over })) sent.set(name, value)
    return sent
  }
  const shown = { serverId: SERVER, orgId: ORG, revision: 9, by: ADMIN_ID }
  beforeEach(() => {
    state.tellStop.mockReset()
    state.tellStop.mockResolvedValue('heard')
  })

  it('refuses an organization’s owner and a stranger, and sends nothing on', async () => {
    state.db.user = { id: OWNER_OF_AN_ORG }
    expect(await tellStopAction(null, form())).toEqual(NOT_ADMIN)
    state.db.user = null
    expect(await tellStopAction(null, form())).toEqual(SIGN_IN)
    expect(state.tellStop).not.toHaveBeenCalled()
  })

  it('sends a failed step on, in the name of the administrator who is signed in and nobody else', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await tellStopAction(null, form({ by: OWNER_OF_AN_ORG }))).toMatchObject({ ok: true, text: expect.stringMatching(/comes back here/) })
    await tellStopAction(null, form({ step: 'verifying' }))
    expect(state.tellStop.mock.calls).toEqual([[{ ...shown, step: 'rebuilding' }], [{ ...shown, step: 'verifying' }]])
  })

  it('says what became of a reinstall as the button pressed says it, and what follows', async () => {
    state.db.user = { id: ADMIN_ID }
    expect(await tellStopAction(null, form({ step: 'reinstall', found: 'taken' }))).toMatchObject({ ok: true, text: expect.stringMatching(/checked/) })
    expect(await tellStopAction(null, form({ step: 'reinstall', found: 'not-taken' }))).toMatchObject({ ok: true, text: expect.stringMatching(/sent again/) })
    expect(state.tellStop.mock.calls.map(([word]) => word)).toEqual([
      { ...shown, step: 'reinstall', taken: true },
      { ...shown, step: 'reinstall', taken: false },
    ])
  })

  it('says so when the server moved on, or when nothing was written down', async () => {
    state.db.user = { id: ADMIN_ID }
    state.tellStop.mockResolvedValue('late')
    expect(await tellStopAction(null, form())).toMatchObject({ ok: false, text: expect.stringMatching(/moved on after the page opened/) })
    state.tellStop.mockResolvedValue(null)
    expect(await tellStopAction(null, form())).toMatchObject({ ok: false, text: expect.stringMatching(/could not be saved/) })
  })

  it('takes no form it cannot read, a reinstall nobody said anything of included', async () => {
    state.db.user = { id: ADMIN_ID }
    const unread: Record<string, string>[] = [{ server: 'all' }, { org: '' }, { revision: '-1' }, { step: 'draining' }, { step: 'reinstall' }, { step: 'reinstall', found: 'perhaps' }]
    for (const over of unread) {
      expect(await tellStopAction(null, form(over)), JSON.stringify(over)).toMatchObject({ ok: false, text: expect.stringMatching(/could not be read/) })
    }
    expect(state.tellStop).not.toHaveBeenCalled()
  })
})
