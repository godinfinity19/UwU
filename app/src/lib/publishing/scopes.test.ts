import { describe, expect, it } from 'vitest';

import { META_SCOPES } from '@/lib/meta/login';
import { MESSAGES } from '@/lib/messages';

import { META_SCOPE_WORDS, SCOPE_WORDS } from './scopes';

describe('the permissions the Publishing page lists', () => {
  it('are exactly the ones Meta’s sign-in asks for, in its order', () => {
    expect(Object.keys(SCOPE_WORDS)).toEqual([...META_SCOPES]);
    expect(META_SCOPE_WORDS).toEqual(META_SCOPES.map((scope) => SCOPE_WORDS[scope]));
  });

  it('each have words in both languages', () => {
    for (const key of META_SCOPE_WORDS) {
      expect(MESSAGES.en[key]).toBeTruthy();
      expect(MESSAGES.ar[key]).toBeTruthy();
    }
  });
});
