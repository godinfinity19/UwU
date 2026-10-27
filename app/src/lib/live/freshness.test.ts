import { describe, expect, it } from 'vitest'

import { checkFreshness, isCheckRecordDue } from './freshness'

/**
 * How fresh a connection's last recorded check is (W-40): the health check
 * asks every engine each minute but records an unchanged answer only once a
 * quarter of an hour, so a card can say when it was last checked, and say so
 * plainly when the checks have stopped.
 */

const NOW = Date.UTC(2026, 9, 27, 12, 0, 0)
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()

describe('isCheckRecordDue', () => {
  it('is due for a connection never checked, and once its last record is a quarter of an hour old', () => {
    expect(isCheckRecordDue(null, NOW)).toBe(true)
    expect(isCheckRecordDue(minutesAgo(15), NOW)).toBe(true)
    expect(isCheckRecordDue(minutesAgo(60 * 37), NOW)).toBe(true)
  })

  it('is not due while the last record is younger than a quarter of an hour', () => {
    expect(isCheckRecordDue(minutesAgo(14), NOW)).toBe(false)
    expect(isCheckRecordDue(minutesAgo(0), NOW)).toBe(false)
  })
})

describe('checkFreshness', () => {
  it('calls a connection with no recorded check never checked', () => {
    expect(checkFreshness(null, NOW)).toBe('never')
  })

  it('calls a check current for half an hour, two records of the quarter hour', () => {
    expect(checkFreshness(minutesAgo(1), NOW)).toBe('current')
    expect(checkFreshness(minutesAgo(29), NOW)).toBe('current')
  })

  it('calls the checks late once the last record is half an hour old', () => {
    expect(checkFreshness(minutesAgo(30), NOW)).toBe('late')
    expect(checkFreshness(minutesAgo(60 * 37), NOW)).toBe('late')
  })
})
