import { afterEach, describe, expect, it, vi } from 'vitest';

import { metaFailure } from './meta-flow';

/** Meta's refusal at a step of its sign-in: our words for the page, Meta's own in the server's log (ADR-108). */

afterEach(() => {
  vi.restoreAllMocks();
});

describe('metaFailure', () => {
  it('hands the page our words, and writes Meta’s own, with the status and the code, to the server’s log', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = metaFailure({ kind: 'rejected', status: 400, code: 100, detail: 'Unsupported get request' }, 'checking the chosen Page');
    expect(failure).toMatchObject({ ok: false, key: 'pub.err.rejected' });
    expect(logged.mock.calls.flat().join(' ')).toBe('[publishing] checking the chosen Page: Meta answered rejected (HTTP 400, code 100): Unsupported get request');
  });

  it('writes the line of a call that did not reach Meta with every address in it cut at its query, where a token travels', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const address = 'https://graph.facebook.com/v25.0/me/accounts?access_token=kept-out-of-the-log';
    metaFailure({ kind: 'unreachable', detail: `connection lost: ${address}` }, 'checking the chosen Page');
    expect(logged.mock.calls.flat().join(' ')).toBe('[publishing] checking the chosen Page: Meta answered unreachable: connection lost: https://graph.facebook.com/v25.0/me/accounts');
  });
});
