import { describe, expect, it, vi } from 'vitest'

import { runEach } from './minute'

/**
 * The minute's jobs side by side (ADR-091 rule 5, ADR-117): the health check and the scheduler each run to their
 * end whatever the other does, and a minute in which either failed still fails, naming it, so the failure is
 * logged rather than swallowed.
 */

describe('runEach', () => {
  it('runs every job, though one fails, and fails the minute naming the one that did', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const health = vi.fn(async () => {
      throw new Error('the health plan answered 503')
    })
    const publishing = vi.fn(async () => 3)

    await expect(runEach({ health, publishing })).rejects.toThrow(/health/)

    expect(health).toHaveBeenCalledTimes(1)
    expect(publishing).toHaveBeenCalledTimes(1)
    expect(logged.mock.calls.flat().join(' ')).toMatch(/health/)
    logged.mockRestore()
  })

  it('names every job that failed', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing = async (): Promise<never> => {
      throw new Error('down')
    }

    await expect(runEach({ health: failing, publishing: failing })).rejects.toThrow(/health and publishing/)
    logged.mockRestore()
  })

  it('ends quietly when every job ran', async () => {
    await expect(runEach({ health: async () => 2, publishing: async () => 0 })).resolves.toBeUndefined()
  })
})
