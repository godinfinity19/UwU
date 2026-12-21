import 'server-only'

import type { Connected, ErasurePlan, PlannedOrganization } from '@/lib/org/erasure'
import type { PlatformCopy } from '@/lib/platform/copy'
import type { ErasureFate } from '@/types/db'

/** One kind of thing an organization to erase still holds outside the database, and how many. */
export type ErasureOutside = { readonly label: string; readonly count: number }

/** One organization of the plan, in the administrator's words. */
export type ErasureRow = {
  readonly id: string
  readonly name: string
  readonly fate: ErasureFate
  readonly label: string
  readonly line: string
  readonly outside: readonly ErasureOutside[]
}

/**
 * An account's erasure as the platform page shows it before anything is erased (PRD-61): every word already in the
 * administrator's language, the organizations a confirmation sends back (`erase`), and the reading it came from
 * (`read`), so the page answers a confirmation under the plan it confirmed and a plan read again is held afresh.
 */
export type ErasurePlanView = {
  readonly read: string
  readonly account: ErasurePlan['account']
  readonly rows: readonly ErasureRow[]
  readonly verdict: string
  readonly canErase: boolean
  readonly erase: readonly string[]
}

type Words = PlatformCopy['erasure']
type Block = 'own' | 'refuse' | 'held' | 'servers'

/** What an organization holds outside, in the order the erasure lets go of it. */
const OUTSIDE: ReadonlyArray<keyof Connected> = ['publishing', 'engines', 'clipFiles', 'servers']

/** The plan in words, for the administrator `admin`; `read` names this reading of it. */
export function planView(words: Words, plan: ErasurePlan, admin: string, read: string): ErasurePlanView {
  const erase = plan.organizations.filter((organization) => organization.fate === 'erase').map((organization) => organization.id)
  const block = blockOf(plan, admin)
  const verdict = block ?? (erase.length > 0 ? 'erase' : plan.organizations.length > 0 ? 'leave' : 'none')
  return {
    read,
    account: plan.account,
    rows: plan.organizations.map((organization) => rowOf(words, organization)),
    verdict: words.verdict[verdict],
    canErase: block === null,
    erase,
  }
}

/**
 * Why the button is not offered: the administrator's own account first, then what the erasure itself stops on, in its
 * own order (`readyToLetGo`).
 */
function blockOf(plan: ErasurePlan, admin: string): Block | null {
  if (plan.account.id.toLowerCase() === admin.toLowerCase()) return 'own'
  if (plan.organizations.some((organization) => organization.fate === 'refuse')) return 'refuse'
  if (plan.organizations.some((organization) => organization.fate === 'held')) return 'held'
  if (plan.organizations.some((organization) => (organization.connected?.servers ?? 0) > 0)) return 'servers'
  return null
}

function rowOf(words: Words, { id, name, fate, connected }: PlannedOrganization): ErasureRow {
  const outside = connected
    ? OUTSIDE.filter((kind) => connected[kind] > 0).map((kind) => ({ label: words.outside[kind], count: connected[kind] }))
    : []
  return { id, name: name || words.unnamed, fate, label: words.fates[fate].label, line: words.fates[fate].line, outside }
}
