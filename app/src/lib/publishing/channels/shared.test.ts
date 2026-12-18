import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReachableAccount } from '../accounts';
import type { PlatformError } from '../platform-error';

import type { Settle } from './types';

const sdk = vi.hoisted(() => ({ captureMessage: vi.fn() }));
vi.mock('@sentry/nextjs', () => sdk);
const accounts = vi.hoisted(() => ({ markExpired: vi.fn(async () => undefined) }));
vi.mock('../accounts', () => accounts);
const engine = vi.hoisted(() => ({ askForClip: vi.fn() }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askForClip: engine.askForClip,
}));
const addresses = vi.hoisted(() => ({ clipAddress: vi.fn() }));
vi.mock('../clip-address', () => addresses);

import { REQUEST_BYTES_MAX } from '../clip-bytes';

import { metaSourceFor, refused } from './shared';

/**
 * A send a platform refused is told to the error tracker as well as written to the server's log (W-199): while an
 * Instagram upload failed three times on 2026-12-16 and 17, the only trace was a line in a Worker's tail, and the
 * owner asked where the tracker was (BUG-61). What is told is the log's own line, grouped by platform and kind.
 */

const account: ReachableAccount = {
  id: 'account-1',
  platform: 'instagram',
  externalId: '17841400000000000',
  name: 'Fardous Nashaat',
  handle: 'fardousnashaat',
  token: 'a-page-token',
  parentId: 'page-1',
};

const settle = vi.fn<Settle>(async (status, key) => ({ accountId: account.id, status, key }));

beforeEach(() => {
  sdk.captureMessage.mockReset();
  accounts.markExpired.mockClear();
  settle.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('refused', () => {
  it('tells the tracker a send was refused, in the log’s own line, grouped by its platform and kind', async () => {
    const error: PlatformError = { kind: 'unreachable', detail: 'Meta holds 5 of 9 bytes; it was lost on the way (Network connection lost.).' };
    expect(await refused('org-1', account, error, settle)).toEqual({ accountId: 'account-1', status: 'failed', key: 'pub.err.unreachable' });
    const line = 'a clip was not sent to instagram: unreachable: Meta holds 5 of 9 bytes; it was lost on the way (Network connection lost.).';
    expect(console.error).toHaveBeenCalledWith(`[publishing] ${line}`);
    expect(sdk.captureMessage).toHaveBeenCalledWith(line, {
      level: 'error',
      tags: { where: 'publish.refused', platform: 'instagram', kind: 'unreachable' },
      fingerprint: ['trouble', 'publish.refused', 'instagram', 'unreachable'],
    });
  });

  it('tells a refusal that is the person’s to know as a warning, and names no account', async () => {
    for (const error of [
      { kind: 'limit', detail: 'Application request limit reached' },
      { kind: 'permission', detail: 'Requires instagram_content_publish' },
      { kind: 'refused', reason: 'banned', detail: 'The account cannot post' },
    ] as const satisfies readonly PlatformError[]) {
      sdk.captureMessage.mockReset();
      await refused('org-1', account, error, settle);
      const [line, context] = sdk.captureMessage.mock.calls[0] ?? [];
      expect(context).toMatchObject({ level: 'warning', tags: { kind: error.kind } });
      for (const name of [account.name, account.handle, account.externalId, account.token]) expect(String(line)).not.toContain(name);
    }
  });

  it('still settles the publication when the tracker cannot be told', async () => {
    sdk.captureMessage.mockImplementation(() => {
      throw new Error('the tracker is down');
    });
    const error: PlatformError = { kind: 'rejected', status: 400, code: 352, detail: 'The video format is not supported.' };
    expect(await refused('org-1', account, error, settle)).toEqual({ accountId: 'account-1', status: 'failed', key: 'pub.err.rejected' });
  });

  it('tells nothing of a sign-in that ended: the account is marked to be connected again instead', async () => {
    await refused('org-1', account, { kind: 'expired', detail: 'Error validating access token' }, settle);
    expect(accounts.markExpired).toHaveBeenCalledWith('org-1', 'account-1', 'Error validating access token');
    expect(sdk.captureMessage).not.toHaveBeenCalled();
  });
});

/**
 * A clip as Meta's upload takes it (ADR-172, BUG-61): Meta keeps no byte of a request the Worker cuts, and no request
 * of ours may carry more than 95 MiB, so a larger clip goes as an address Meta fetches it from itself.
 */
describe('metaSourceFor', () => {
  const door = { baseUrl: 'https://n8n.shop.example.com', runKey: 'run-key' };
  const step = (reportedBytes: number) => ({ orgId: 'org-1', publicationId: 'publication-1', clip: { door, engineRunId: '1126', n: 1, reportedBytes, seconds: 180 } });
  const stream = () => new ReadableStream<Uint8Array>({ start: (controller) => controller.close() });

  beforeEach(() => {
    engine.askForClip.mockReset().mockImplementation(async () => ({ ok: true, value: { body: stream(), length: null } }));
    addresses.clipAddress.mockReset().mockResolvedValue('https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=ticket');
  });

  it('sends a clip one request can carry as its bytes, opened from the engine and opened again for a second send', async () => {
    const source = await metaSourceFor(step(REQUEST_BYTES_MAX));
    expect(source).toMatchObject({ kind: 'bytes', clip: { length: REQUEST_BYTES_MAX } });
    expect(engine.askForClip).toHaveBeenCalledWith(door, '1126', 'clip-1.mp4');
    if (source?.kind !== 'bytes') throw new Error('not bytes');
    await source.reopen();
    expect(engine.askForClip).toHaveBeenCalledTimes(2);
    expect(addresses.clipAddress).not.toHaveBeenCalled();
  });

  it('hands a larger clip over as an address of this publication’s clip, without opening the engine', async () => {
    const source = await metaSourceFor(step(144_079_417));
    expect(source).toEqual({ kind: 'address', url: 'https://dashboard.example.com/api/clip-fetch/clip-1.mp4?t=ticket' });
    expect(addresses.clipAddress).toHaveBeenCalledWith({ orgId: 'org-1', publicationId: 'publication-1', n: 1, bytes: 144_079_417 });
    expect(engine.askForClip).not.toHaveBeenCalled();
  });

  it('sends nothing when no address can be made, nor when the engine does not hand the clip over', async () => {
    addresses.clipAddress.mockResolvedValue(null);
    expect(await metaSourceFor(step(144_079_417))).toBeNull();
    engine.askForClip.mockResolvedValue({ ok: false, error: { kind: 'unreachable', detail: 'fetch failed' } });
    expect(await metaSourceFor(step(1024))).toBeNull();
  });
});
