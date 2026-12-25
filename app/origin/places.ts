/**
 * Places for so many at once, and a line for whoever comes while they are taken. Everyone counts against
 * several shares: that of all, and those of whatever they have in common with others. A place is theirs
 * when each of their shares has room, so somebody who asks for forty things at once waits behind
 * themselves, and whoever comes after them goes past.
 */
export interface Share {
  /** Whose it is. Two askers with the same word here count together. */
  readonly of: string
  /** How many of them may have a place at once. */
  readonly places: number
  /** How many more of them may wait. */
  readonly line: number
}

export interface Place {
  /** True once it is theirs; false when there was no room to wait, or the wait is over. */
  readonly comes: Promise<boolean>
  /** From now on it is theirs this long and no longer. `onOver` hears it when it is taken back by then. */
  keepFor(ms: number, onOver?: () => void): void
  /** Gives the place back or leaves the line, whichever it is by then. */
  leave(): void
}

export interface Places {
  ask(shares: readonly Share[]): Place
}

export interface PlacesOptions {
  /** The longest anyone waits in line. */
  readonly waitMs: number
}

interface Asker {
  readonly shares: readonly Share[]
  readonly settle: (isTheirs: boolean) => void
  timer?: NodeJS.Timeout
}

/** Whether each of an asker's shares has room for one more among these. */
function hasRoom(asker: Asker, among: ReadonlySet<Asker>, room: 'places' | 'line'): boolean {
  const others = [...among]
  return asker.shares.every((share) => {
    const isOfIt = ({ shares }: Asker): boolean => shares.some(({ of }) => of === share.of)
    return others.filter(isOfIt).length < share[room]
  })
}

export function openPlaces({ waitMs }: PlacesOptions): Places {
  const inside = new Set<Asker>()
  const line = new Set<Asker>()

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
    for (const next of line) if (hasRoom(next, inside, 'places')) letIn(next)
  }

  function standInLine(asker: Asker): void {
    line.add(asker)
    asker.timer = setTimeout(leave, waitMs, asker)
  }

  function keepFor(asker: Asker, ms: number, onOver?: () => void): void {
    if (!inside.has(asker)) return
    clearTimeout(asker.timer)
    asker.timer = setTimeout(() => {
      leave(asker)
      onOver?.()
    }, ms)
  }

  return {
    ask(shares) {
      let settle: Asker['settle'] = () => undefined
      const comes = new Promise<boolean>((resolve) => (settle = resolve))
      const asker: Asker = { shares, settle }
      if (hasRoom(asker, inside, 'places')) letIn(asker)
      else if (hasRoom(asker, line, 'line')) standInLine(asker)
      else settle(false)
      return { comes, keepFor: (...time) => keepFor(asker, ...time), leave: () => leave(asker) }
    },
  }
}
