import { beforeEach, describe, expect, it, vi } from 'vitest';

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN = '33333333-3333-4333-8333-333333333333';
const NOW = Date.UTC(2026, 11, 15, 14, 0, 0);
const HOUR = 60 * 60 * 1000;

const state = { ready: true, origin: 'https://dashboard.example.com' };

vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => {
    const opened = /^sealed\((.*)\)$/s.exec(sealed);
    if (!opened?.[1]) throw new Error('Invalid ciphertext format.');
    return opened[1];
  },
}));
vi.mock('@/lib/editor/router', () => ({ editorReady: () => state.ready }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => state.origin }));

const { modelHandoff, openPass, PASS_LIFETIME_MS, sealPass } = await import('./pass');

const sealedWith = (fields: Record<string, unknown>): string =>
  `sealed(${JSON.stringify({ v: 1, org: ORG, connection: CONN, id: crypto.randomUUID(), exp: NOW + HOUR, ...fields })})`;

beforeEach(() => {
  state.ready = true;
  state.origin = 'https://dashboard.example.com';
});

describe('the pass a run carries to the model (ADR-166)', () => {
  it('opens to its organisation and its connection for three hours, and not a moment after', () => {
    const sealed = sealPass(ORG, CONN, NOW);
    expect(openPass(sealed, NOW)).toMatchObject({ org: ORG, connection: CONN, exp: NOW + PASS_LIFETIME_MS });
    expect(openPass(sealed, NOW + PASS_LIFETIME_MS - 1)).not.toBeNull();
    expect(openPass(sealed, NOW + PASS_LIFETIME_MS)).toBeNull();
    expect(PASS_LIFETIME_MS).toBe(3 * HOUR);
  });

  it('gives every pass a number of its own, so one run\'s allowance is never another\'s', () => {
    expect(openPass(sealPass(ORG, CONN, NOW), NOW)?.id).not.toBe(openPass(sealPass(ORG, CONN, NOW), NOW)?.id);
  });

  it('opens nothing that is not a pass of ours, is damaged, or says it lasts longer than any pass does', () => {
    for (const sealed of [undefined, null, 42, '', 'v2.k.iv.tag.data', 'sealed(not json)', `sealed(${'x'.repeat(2001)})`,
      sealedWith({ v: 2 }), sealedWith({ org: 'not-a-guid' }), sealedWith({ exp: 'soon' }), sealedWith({ exp: NOW + PASS_LIFETIME_MS + 1 })]) {
      expect(openPass(sealed, NOW)).toBeNull();
    }
  });

  it('hands a run the gateway on the dashboard\'s own address with a fresh pass', () => {
    const handoff = modelHandoff(ORG, CONN, NOW);
    expect(handoff?.url).toBe('https://dashboard.example.com/api/engine-model');
    expect(openPass(handoff?.pass, NOW)).toMatchObject({ org: ORG, connection: CONN });
  });

  it('hands nothing while the editor\'s seat is empty, or where the dashboard has no address an engine can reach', () => {
    state.ready = false;
    expect(modelHandoff(ORG, CONN, NOW)).toBeUndefined();
    state.ready = true;
    state.origin = '';
    expect(modelHandoff(ORG, CONN, NOW)).toBeUndefined();
  });
});
