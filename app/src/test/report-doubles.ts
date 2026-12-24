import type { Delivery, Lookup, Receipt, ReportDestination, ReportJournal, ReportRun } from '@/lib/templates/daily-report/ports'

/** The report's journal in memory, with the two promises a database keeps: a key once, and a change only from the revision read. */
export function memoryJournal(): ReportJournal {
  const runs = new Map<string, ReportRun>()
  return {
    async begin(run) {
      const kept = runs.get(run.key)
      if (kept === undefined) runs.set(run.key, run)
      return kept ?? null
    },
    async replace(held, next) {
      if (runs.get(held.key)?.revision !== held.revision) return false
      runs.set(held.key, next)
      return true
    },
    async history(org, install) {
      return [...runs.values()].filter((run) => run.org === org && run.install === install).sort((a, b) => (a.day < b.day ? 1 : -1))
    },
  }
}

/**
 * How the test destination meets the next report: it takes it, refuses it, takes it and says nothing, never sees it
 * and says nothing, or takes it as the sender dies.
 */
export type Mood = 'takes' | 'refuses' | 'takes-in-silence' | 'never-sees' | 'sender-dies'

type Taken = { readonly key: string; readonly address: string; readonly text: string; readonly receipt: Receipt }

export type TestDestination = ReportDestination & {
  /** every report it holds, a repeated one again: it keeps what it is sent, so a second send shows */
  readonly taken: readonly Taken[]
  mood: Mood
  /** whether it answers when asked what it holds */
  answersLookups: boolean
  /** what every answer of it waits for, so two runs can be made to overlap */
  beforeAnswer: () => Promise<void>
}

/** A wait that ends for everyone once `count` have come to it. */
export function meetingOf(count: number): () => Promise<void> {
  let come = 0
  let open: () => void = () => undefined
  const all = new Promise<void>((resolve) => (open = resolve))
  return () => {
    come += 1
    if (come === count) open()
    return all
  }
}

/** A destination that reaches nobody. */
export function testDestination(): TestDestination {
  const taken: Taken[] = []
  return {
    taken,
    mood: 'takes',
    answersLookups: true,
    beforeAnswer: () => Promise.resolve(),
    async deliver({ key, address, report }): Promise<Delivery> {
      if (this.mood === 'refuses') return { kind: 'refused' }
      if (this.mood === 'never-sees') return { kind: 'unanswered' }
      const receipt = { id: `receipt-${taken.length + 1}`, at: taken.length }
      taken.push({ key, address, text: report.text, receipt })
      await this.beforeAnswer()
      if (this.mood === 'sender-dies') throw new Error('the sender died before it heard the answer')
      return this.mood === 'takes' ? { kind: 'accepted', receipt } : { kind: 'unanswered' }
    },
    async lookUp(key): Promise<Lookup> {
      if (!this.answersLookups) return { kind: 'unanswered' }
      const held = taken.find((report) => report.key === key)
      await this.beforeAnswer()
      return held === undefined ? { kind: 'absent' } : { kind: 'held', receipt: held.receipt }
    },
  }
}
