import { describe, expect, it, vi } from 'vitest';

import { fail } from '@/lib/action-result';
import type { ReachableAccount } from '@/lib/publishing/accounts';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import type { OwnedVideo } from '@/lib/youtube/ownership';

vi.mock('server-only', () => ({}));
const reported = vi.hoisted(() => [] as Array<{ where: string; level: string }>);
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (where: string, _line: string, level: string) => {
    reported.push({ where, level });
  },
}));

const { checkOwnership } = await import('./ownership');

/**
 * The ownership check a YouTube run starts with (ADR-173), through its port: the account is reached in the caller's
 * organization, the video is read with that account's own sign-in, and YouTube's answer decides. Each refusal is a
 * message the person can act on; a refusal by YouTube itself reaches the error tracker.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = 'a0000000-0000-4000-8000-000000000003';
const CHANNEL = 'UC' + 'a'.repeat(22);
const VIDEO = 'dQw4w9WgXcQ';

const youtubeAccount = (overrides: Partial<ReachableAccount> = {}): ReachableAccount => ({
  id: ACCOUNT,
  platform: 'youtube',
  externalId: CHANNEL,
  name: 'My channel',
  handle: '@mine',
  token: 'ya29.owner',
  parentId: null,
  ...overrides,
});

const owned = (overrides: Partial<OwnedVideo> = {}): OwnedVideo => ({
  videoId: VIDEO,
  channelId: CHANNEL,
  channelTitle: 'The shop, as YouTube names it now',
  title: 'Episode 12: the shop',
  live: 'none',
  privacy: 'public',
  publishedAt: '2026-12-01T10:00:00.000Z',
  file: { name: 'episode-12.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
  contentDurationMs: 1_812_000,
  ...overrides,
});

function reads(account: ReachableAccount | ReturnType<typeof fail>, video: PlatformResult<OwnedVideo | null>) {
  return { reach: vi.fn(async () => account), read: vi.fn(async () => video) };
}
const readAnswer = async (video: OwnedVideo | null): Promise<PlatformResult<OwnedVideo | null>> => platformOk(video);

describe('checkOwnership', () => {
  it('reaches the account in the caller’s organization, reads the video once with its own sign-in, and gives the owner record with the title beside it', async () => {
    const port = reads(youtubeAccount(), await readAnswer(owned()));
    const checked = await checkOwnership(ORG, ACCOUNT, VIDEO, port);
    expect(port.reach).toHaveBeenCalledWith(ORG, ACCOUNT);
    expect(port.read).toHaveBeenCalledWith('ya29.owner', VIDEO);
    expect(port.read).toHaveBeenCalledTimes(1);
    // the record itself holds no title: it is kept with the run and matched against, and the run's request names the video
    expect(checked).toEqual({
      record: {
        videoId: VIDEO,
        channelId: CHANNEL,
        fileName: 'episode-12.mp4',
        fileSizeBytes: 734_003_200,
        durationMs: 1_812_345,
        durationSource: 'fileDetails',
        publishedAt: '2026-12-01T10:00:00.000Z',
        privacyStatus: 'public',
      },
      title: 'Episode 12: the shop',
      channel: 'The shop, as YouTube names it now',
    });
  });

  it('says what reaching the account said, and reads nothing', async () => {
    const port = reads(fail('pub.err.expired'), await readAnswer(owned()));
    expect(await checkOwnership(ORG, ACCOUNT, VIDEO, port)).toEqual(fail('pub.err.expired'));
    expect(port.read).not.toHaveBeenCalled();
  });

  it('asks for a YouTube channel when the account chosen is another platform’s, and reads nothing', async () => {
    const port = reads(youtubeAccount({ platform: 'facebook' }), await readAnswer(owned()));
    expect(await checkOwnership(ORG, ACCOUNT, VIDEO, port)).toEqual(fail('clips.err.connectChannel'));
    expect(port.read).not.toHaveBeenCalled();
  });

  it('names each refusal of the verdict as a message the person can act on', async () => {
    const cases = [
      [null, 'clips.err.notOnChannel'],
      [owned({ channelId: 'UC' + 'b'.repeat(22) }), 'clips.err.notOnChannel'],
      [owned({ file: null }), 'clips.err.ownerUnconfirmed'],
      [owned({ live: 'upcoming' }), 'clips.why.live-video'],
    ] as const;
    for (const [video, key] of cases) {
      expect(await checkOwnership(ORG, ACCOUNT, VIDEO, reads(youtubeAccount(), await readAnswer(video)))).toEqual(fail(key));
    }
  });

  it('says YouTube’s refusal of the read in plain words and tells the error tracker', async () => {
    reported.length = 0;
    const port = reads(youtubeAccount(), platformFail({ kind: 'rejected', status: 403, code: null, detail: 'quota' }));
    const answer = await checkOwnership(ORG, ACCOUNT, VIDEO, port);
    expect(answer).toMatchObject({ ok: false });
    expect(reported).toEqual([{ where: 'youtube.ownership', level: 'error' }]);
  });
});
