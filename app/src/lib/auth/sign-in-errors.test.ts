import { describe, expect, it } from 'vitest';

import { MESSAGES } from '@/lib/messages';

import { SIGN_IN_ERRORS, signInErrorSaying } from './sign-in-errors';

describe('signInErrorSaying', () => {
  it('says something, in both languages, for every reason a sign-in comes back with', () => {
    for (const value of Object.values(SIGN_IN_ERRORS)) {
      const key = signInErrorSaying(value);
      expect(key, value).not.toBeNull();
      if (!key) continue;
      expect(MESSAGES.en[key], value).toBeTruthy();
      expect(MESSAGES.ar[key], value).toBeTruthy();
    }
  });

  it('ignores anything else, the prototype included', () => {
    for (const value of ['', 'nope', 'constructor', '__proto__', 'toString', '<script>', undefined, null, 7, ['google_off']]) {
      expect(signInErrorSaying(value)).toBeNull();
    }
  });
});
