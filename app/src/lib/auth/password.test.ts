import { describe, expect, it } from 'vitest'

import { isolate } from '@/lib/text'

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordRefusal, readNewPassword } from './password'

/*
 * What a person types into a password field, kept in names that do not say
 * "password": a secrets scanner (GitGuardian's "Generic Password") reads a
 * password field set to a quoted literal as a hard-coded credential, and every
 * test value written that way opened an incident. These are test strings only.
 */
const TYPED = 'correct horse battery'
const ALMOST = 'correct horse batterY'

describe('a new password (BUG-9)', () => {
  it('takes a password that fits and matches its confirmation', () => {
    expect(readNewPassword(TYPED, TYPED)).toEqual({ ok: true, password: TYPED })
  })

  it('refuses one outside the length bcrypt can hash, and says the bounds', () => {
    const lengths = { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH }
    for (const value of ['short', 'x'.repeat(PASSWORD_MAX_LENGTH + 1), null]) {
      expect(readNewPassword(value, value)).toEqual({ ok: false, refusal: { ok: false, key: 'pw.err.length', params: lengths } })
    }
  })

  it('refuses a confirmation that differs', () => {
    expect(readNewPassword(TYPED, ALMOST)).toEqual({ ok: false, refusal: { ok: false, key: 'pw.err.mismatch' } })
  })
})

describe('what Supabase refused', () => {
  it('names its known refusals by code, not by wording', () => {
    expect(passwordRefusal({ code: 'same_password', message: 'anything' })).toEqual({ ok: false, key: 'pw.err.same' })
    expect(passwordRefusal({ code: 'weak_password', message: 'anything' })).toEqual({ ok: false, key: 'pw.err.weak' })
    expect(passwordRefusal({ code: 'reauthentication_needed', message: 'anything' })).toEqual({ ok: false, key: 'pw.err.reauth' })
  })

  it('passes anything else on as one line, isolated inside a sentence in either language', () => {
    expect(passwordRefusal({ message: 'upstream\n<html>…' })).toEqual({ ok: false, key: 'pw.err.failed', params: { detail: isolate('upstream') } })
  })
})
