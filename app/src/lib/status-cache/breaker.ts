/** Stops asking a store that keeps failing: after `failures` in a row, nothing for `openMs`, then one try. */

export type BreakerOptions = { readonly failures: number; readonly openMs: number }

export function breaker({ failures, openMs }: BreakerOptions, now: () => number) {
  let inARow = 0
  let openedAt: number | null = null
  let trying = false

  return {
    allows(): boolean {
      if (openedAt === null) return true
      if (trying || now() - openedAt < openMs) return false
      trying = true
      return true
    },
    worked(): void {
      inARow = 0
      openedAt = null
      trying = false
    },
    failed(): void {
      inARow += 1
      if (trying || inARow >= failures) openedAt = now()
      trying = false
    },
  }
}
