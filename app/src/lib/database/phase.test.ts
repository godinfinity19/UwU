import { describe, expect, it, vi } from 'vitest'

import { readPhase } from './phase'

describe('the phase of the database', () => {
  it.each([undefined, '', '  ', 'supabase', 'supabase\n'])('is supabase when the setting says %j', (word) => {
    expect(readPhase(word)).toBe('supabase')
  })

  it.each(['moving', 'own'])('is %s when the setting says so', (word) => {
    expect(readPhase(word)).toBe(word)
  })

  it.each(['Own', 'onw', 'true', 'own,moving'])('waits as in moving on a word it cannot read (%s), and says so', (word) => {
    const told = vi.fn()
    expect(readPhase(word, told)).toBe('moving')
    expect(told).toHaveBeenCalledOnce()
  })

  it('tells nothing for a word it reads, and never repeats the word it could not', () => {
    const told = vi.fn()
    readPhase('own', told)
    expect(told).not.toHaveBeenCalled()
    readPhase('a-pasted-key', told)
    expect(String(told.mock.calls[0])).not.toContain('a-pasted-key')
  })
})
