import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CLIP_FETCH_PATH } from '@/lib/site-paths';

/**
 * The address Meta fetches a clip from (ADR-172): on the dashboard's host, under the clip's own name, with a ticket in
 * its query that opens that one publication's clip, of that size, for half an hour.
 */

const KEY = Buffer.alloc(32, 7);
const ORG = '11111111-1111-4111-8111-111111111111';
const PUBLICATION = '42f72757-5cb3-4978-b88b-1c857a97dc8f';
const NOW = Date.UTC(2026, 11, 18, 3, 0, 0);

const state = vi.hoisted(() => ({ dashboard: 'https://dashboard.example.com/' }));

vi.mock('@/lib/env', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/env')>()), getEncryptionKey: () => KEY }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => state.dashboard }));

const { clipAddress } = await import('./clip-address');
const { verifyClipTicket } = await import('./clip-ticket');

beforeEach(() => {
  state.dashboard = 'https://dashboard.example.com/';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('clipAddress', () => {
  it('names the clip on the dashboard’s host, with a ticket in its query for that publication’s clip of that size', async () => {
    const made = await clipAddress({ orgId: ORG, publicationId: PUBLICATION, n: 3, bytes: 144_079_417 }, NOW);
    const url = new URL(made ?? 'about:blank');
    expect([url.origin, url.pathname]).toEqual(['https://dashboard.example.com', `${CLIP_FETCH_PATH}/clip-3.mp4`]);
    await expect(verifyClipTicket(new Uint8Array(KEY), url.searchParams.get('t') ?? '', NOW)).resolves.toMatchObject({
      orgId: ORG,
      publicationId: PUBLICATION,
      bytes: 144_079_417,
    });
  });

  it('makes none, and says why in the log, when this deployment names no dashboard address', async () => {
    state.dashboard = '';
    await expect(clipAddress({ orgId: ORG, publicationId: PUBLICATION, n: 1, bytes: 10 }, NOW)).resolves.toBeNull();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('names no dashboard address'));
  });
});
