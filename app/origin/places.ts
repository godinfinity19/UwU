/**
 * Places for so much at once, and a line for whoever comes while they are taken. Everyone counts against
 * several shares: that of all, and those of whatever they have in common with others. A place is theirs
 * when each of their shares has room for what they weigh, so somebody who asks for forty things at once waits
 * behind themselves, and whoever comes after them goes past.
 */
export interface Share {
  /** Whose it is. Two askers with the same word here count together. */
  readonly of: string
  /** How much of them may be in at once: so many, or so much of what they weigh. */
  readonly places: number
  /** How many more of them may wait. */
  readonly line: number
}

export interface Place {
  /** True once it is theirs; false when there was no room to wait, or the wait is over. */
  readonly comes: Promise<boolean>
  /** From now on it is theirs this long and no longer. */
  keepFor(ms: number): void
  /** Gives the place back or leaves the line, whichever it is by then. */
  leave(): void
}

export interface AskOptions {
  /** The longest they wait in line. */
  readonly waitMs: number
  /** How much of each share's places they take: one, unless they say. More than a share has never comes. */
  readonly weight?: number
}

export interface Places {
  ask(shares: readonly Share[], options: AskOptions): Place
}

interface Asker {
  readonly shares: readonly Share[]
  readonly weight: number
  readonly settle: (isTheirs: boolean) => void
  timer?: NodeJS.Timeout
}

/** Those among these who count in the same share. */
const ofShare = ({ of }: Share, among: ReadonlySet<Asker>): Asker[] =>
  [...among].filter(({ shares }) => shares.some((share) => share.of === of))

export function openPlaces(): Places {
  const inside = new Set<Asker>()
  const line = new Set<Asker>()

  const fitsIn = ({ shares, weight }: Asker): boolean =>
    shares.every((share) => {
      const taken = ofShare(share, inside).reduce((sum, other) => sum + other.weight, 0)
      return taken + weight <= share.places
    })
  const mayWait = ({ shares }: Asker): boolean =>
    shares.every((share) => ofShare(share, line).length < share.line)

  function letIn(asker: Asker): void {
    clearTimeout(asker.timer)
    line.delete(asker)
    inside.add(asker)
    asker.settle(true)
  }

  function leave(asker: Asker): void {
    clearTimeout(asker.timer)
    line.delete(asker)
    asker.settle(false)
    if (!inside.delete(asker)) return
    for (const next of line) if (fitsIn(next)) letIn(next)
  }

  function keepFor(asker: Asker, ms: number): void {
    if (!inside.has(asker)) return
    clearTimeout(asker.timer)
    asker.timer = setTimeout(leave, ms, asker)
  }

  return {
    ask(shares, { waitMs, weight = 1 }) {
      let settle: Asker['settle'] = () => undefined
      const comes = new Promise<boolean>((resolve) => (settle = resolve))
      const asker: Asker = { shares, weight, settle }
      if (fitsIn(asker)) letIn(asker)
      else if (mayWait(asker)) {
        line.add(asker)
        asker.timer = setTimeout(leave, waitMs, asker)
      } else settle(false)
      return { comes, keepFor: (ms) => keepFor(asker, ms), leave: () => leave(asker) }
    },
  }
}
