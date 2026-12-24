import { z } from 'zod'

import { foldGrants } from '@/lib/entitlements/grants'
import { passFor } from '@/lib/products/access'
import type { Profile } from '@/lib/products/manifest'
import { buildRelease } from '@/lib/products/profiles/build'
import { openArtifact, type OpenArtifact } from '@/lib/products/profiles/install'
import { nextDue } from '@/lib/templates/daily-report/calendar'
import { askFunction, copySide, wakeReport, type FunctionAnswer, type Side, type Woken } from '@/lib/templates/daily-report/installed'
import type { ReportRun } from '@/lib/templates/daily-report/ports'
import { REMARK, REPORT_SOURCE } from '@/lib/templates/daily-report/release-source'
import { ANALYZE, CONSUMER, GRANT, world, type World } from '@/lib/vault-functions/fixtures'
import { invokeFunction } from '@/lib/vault-functions/invoke'

import { ORG_A, REPORT_DOCUMENT } from './releases'
import { memoryJournal, testDestination, type TestDestination } from './report-doubles'

/**
 * The daily report installed from each of its two builds, for one set of tests to be asked of both. Each starts from
 * the artifact's bytes. Everything around it is a double, so nothing here can order, charge or send.
 */

const INSTALL = 'i-1'
const SETTINGS = { v: 1, timeZone: 'Africa/Cairo', at: '08:00', fields: ['orders', 'returns'], locale: 'en', destination: { kind: 'test', address: 'desk' } }
const ROWS = [{ at: Date.parse('2026-12-23T12:00:00Z'), orders: 4, items: 6, returns: 1, messages: 2 }]
/** When each install began: the evening before the first report is due. */
const SINCE = Date.parse('2026-12-23T20:00:00Z')
export const DUE = nextDue({ timeZone: SETTINGS.timeZone, at: SETTINGS.at }, SINCE)

export type Bench = {
  wakeAt(now: number): Promise<Woken>
  /** what the customer's reports reach, in whichever build */
  readonly sink: TestDestination
  history(): Promise<readonly ReportRun[]>
  /** asks the company's function for a remark, under the install's own request id */
  remark(requestId: string): Promise<FunctionAnswer>
}

async function opened(profile: Profile): Promise<OpenArtifact> {
  const built = await buildRelease(REPORT_SOURCE, { ...REPORT_DOCUMENT, functions: [REMARK], signer: 'unsigned' })
  if (!built.ok) throw new Error(built.why)
  const answer = await openArtifact({ release: built.release, profile, bytes: built.artifacts[profile], ground: 'test' })
  if (!answer.ok) throw new Error(answer.why)
  return answer.artifact
}

/** The company's side, gone: whatever is asked of it throws, and is counted. */
export function goneSide(): { readonly side: Side; readonly asked: () => number } {
  let asked = 0
  const refuse = (): never => {
    asked += 1
    throw new Error('the company was asked')
  }
  const side: Side = {
    dayDue: refuse,
    leave: refuse,
    get journal() {
      return refuse()
    },
    get destination() {
      return refuse()
    },
  }
  return { side, asked: () => asked }
}

const remarks = { ...ANALYZE, id: REMARK, input: z.strictObject({ day: z.string() }), output: z.strictObject({ label: z.string() }) }

/** The company's functions, with the install's own consumer and right: nothing of how the install is managed. */
export function functionWorld(disabled = false): World {
  return world([{ ...GRANT, fn: REMARK }], [{ ...remarks, disabled }])
}

export async function managedBench(vault = functionWorld()) {
  const artifact = await opened('managed')
  const [own, companys] = [testDestination(), testDestination()]
  const identity = { revoked: false }
  const kept = memoryJournal()
  const clock = { now: SINCE }
  const ledger = foldGrants([{ kind: 'granted', key: 'e-1', org: ORG_A, grant: 'g-1', products: ['daily-report'], allowance: null, source: 'test', endsAt: null }])
  const company: Side = {
    dayDue: async () => (clock.now >= DUE.at ? DUE.day : null),
    async leave() {
      if (identity.revoked) return null
      const { release } = artifact
      const access = passFor({ releases: [release], ledger, org: ORG_A, now: clock.now, installed: [], release: release.digest })
      return access.ok ? access.pass : null
    },
    journal: kept,
    destination: companys,
  }
  // ready to run at any time, so that turning to it would show
  const copy: Side = {
    dayDue: async () => DUE.day,
    leave: async () => ({ org: ORG_A, release: artifact.release, through: [] }),
    journal: memoryJournal(),
    destination: own,
  }
  return {
    identity,
    /** what the managed build must never use, though it stands beside it */
    unused: own,
    ...benchOf(artifact, { company, copy }, companys, clock, vault),
  }
}

export async function portableBench({ company = goneSide().side, vault = null }: { readonly company?: Side; readonly vault?: World | null } = {}) {
  const artifact = await opened('portable')
  const sink = testDestination()
  const clock = { now: SINCE }
  const copy = copySide({ artifact, owner: ORG_A, schedule: SETTINGS, since: SINCE, clock: () => clock.now, journal: memoryJournal(), destination: sink })
  return benchOf(artifact, { company, copy }, sink, clock, vault)
}

function benchOf(artifact: OpenArtifact, sides: { company: Side; copy: Side }, sink: TestDestination, clock: { now: number }, vault: World | null): Bench {
  const kept = artifact.profile === 'managed' ? sides.company : sides.copy
  return {
    sink,
    async wakeAt(now) {
      clock.now = now
      return wakeReport({ artifact, install: INSTALL, settings: SETTINGS, rows: ROWS }, sides, () => clock.now)
    },
    history: () => kept.journal.history(ORG_A, INSTALL),
    remark: (requestId) =>
      askFunction(artifact, { fn: REMARK, requestId, input: { day: DUE.day } }, vault === null ? null : (body) => invokeFunction(vault.deps, CONSUMER, body)),
  }
}
