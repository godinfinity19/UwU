import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { tiktokChunkPlan, tiktokPostBody, tiktokDraftBody, isTikTokUpload, postTikTokClip, sendTikTokDraft, tiktokProgress } = await import('./posting');
const { patternedClip } = await import('@/test/patterned-clip');

/**
 * How a clip goes to TikTok (ADR-118, ADR-126), against the media transfer guide's own rules (read 2026-11-18): chunks
 * of 5 to 64 MB sent in order, the count rounded down so the last chunk takes what is left (up to 128 MB), a file
 * under 5 MB sent whole; the post's fields as the Direct Post reference names them; a draft for the creator's inbox
 * with the file alone, as the upload reference takes it; and an upload address that is TikTok's.
 */

const MIB = 1024 * 1024;

describe('tiktokChunkPlan', () => {
  it('sends a file under 5 MB whole', () => {
    expect(tiktokChunkPlan(3 * MIB)).toEqual({ chunkSize: 3 * MIB, sizes: [3 * MIB] });
  });

  it('sends a file under one chunk whole, as one chunk of its own size', () => {
    expect(tiktokChunkPlan(8_000_000)).toEqual({ chunkSize: 8_000_000, sizes: [8_000_000] });
  });

  it('rounds the count down and lets the last chunk take the rest', () => {
    // the guide's own example: 30,567,100 bytes
    expect(tiktokChunkPlan(30_567_100)).toEqual({ chunkSize: 10 * MIB, sizes: [10_485_760, 20_081_340] });
    expect(tiktokChunkPlan(50_000_123)).toEqual({ chunkSize: 10 * MIB, sizes: [10_485_760, 10_485_760, 10_485_760, 18_542_843] });
  });

  it('keeps every chunk inside the guide’s bounds for a large file', () => {
    const plan = tiktokChunkPlan(4_000_000_000);
    expect(plan).not.toBeNull();
    expect(plan?.sizes.length).toBe(381);
    expect(plan?.sizes.reduce((sum, size) => sum + size, 0)).toBe(4_000_000_000);
    expect(Math.max(...(plan?.sizes ?? []))).toBeLessThanOrEqual(128 * MIB);
  });

  it('plans nothing for a size that is no file', () => {
    expect(tiktokChunkPlan(0)).toBeNull();
    expect(tiktokChunkPlan(-5)).toBeNull();
    expect(tiktokChunkPlan(1.5)).toBeNull();
  });
});

describe('tiktokPostBody', () => {
  it('names what was chosen as TikTok does, every interaction off unless the person turned it on', () => {
    const body = tiktokPostBody(
      {
        caption: 'New in the shop #sale',
        privacy: 'SELF_ONLY',
        allowComments: true,
        allowDuet: false,
        allowStitch: false,
        coverAtMs: 2500,
        brandContent: false,
        brandOrganic: true,
        aiLabel: false,
      },
      { chunkSize: 10 * MIB, sizes: [10_485_760, 20_081_340] },
    );
    expect(body).toEqual({
      post_info: {
        title: 'New in the shop #sale',
        privacy_level: 'SELF_ONLY',
        disable_comment: false,
        disable_duet: true,
        disable_stitch: true,
        video_cover_timestamp_ms: 2500,
        brand_content_toggle: false,
        brand_organic_toggle: true,
        is_aigc: false,
      },
      source_info: { source: 'FILE_UPLOAD', video_size: 30_567_100, chunk_size: 10 * MIB, total_chunk_count: 2 },
    });
  });

  it('leaves the cover out when none was chosen, so TikTok takes the first frame', () => {
    const body = tiktokPostBody(
      { caption: '', privacy: 'PUBLIC_TO_EVERYONE', allowComments: false, allowDuet: false, allowStitch: false, coverAtMs: null, brandContent: false, brandOrganic: false, aiLabel: true },
      { chunkSize: 3 * MIB, sizes: [3 * MIB] },
    );
    expect(body.post_info).not.toHaveProperty('video_cover_timestamp_ms');
    expect(body.post_info).toMatchObject({ is_aigc: true });
  });
});

describe('tiktokDraftBody', () => {
  it('sends the file alone: the creator writes the post in TikTok, from the draft in the inbox', () => {
    expect(tiktokDraftBody({ chunkSize: 10 * MIB, sizes: [10_485_760, 20_081_340] })).toEqual({
      source_info: { source: 'FILE_UPLOAD', video_size: 30_567_100, chunk_size: 10 * MIB, total_chunk_count: 2 },
    });
  });
});

describe('isTikTokUpload', () => {
  it('takes TikTok’s upload address and nothing else', () => {
    expect(isTikTokUpload('https://open-upload.tiktokapis.com/video/?upload_id=67890&upload_token=Xza123')).toBe(true);
    expect(isTikTokUpload('http://open-upload.tiktokapis.com/video/?upload_id=1')).toBe(false);
    expect(isTikTokUpload('https://tiktokapis.com.evil.example/video/')).toBe(false);
    expect(isTikTokUpload('https://evil.example/?u=open-upload.tiktokapis.com')).toBe(false);
    expect(isTikTokUpload(null)).toBe(false);
  });
});

/**
 * An answer lost on a clip's last chunk is not a refusal (ISSUES BUG-72): TikTok may hold the whole clip and post it,
 * and a post written up as failed is sent again, which puts a second one up. The post's id is held from the first
 * step, so TikTok is asked where it stands: past its upload, or naming every byte (`uploaded_bytes`), it has the clip.
 */
describe('a clip whose last answer from TikTok is lost', () => {
  const UPLOAD = 'https://open-upload.tiktokapis.com/video/?upload_id=1&upload_token=t';
  const STATUS = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/';
  const TOTAL = 21 * MIB;
  const POSTED = { ok: true, value: { publishId: 'v_pub_file~v2-1.1' } };
  const FIELDS = { caption: 'c', privacy: 'SELF_ONLY' as const, allowComments: false, allowDuet: false, allowStitch: false, coverAtMs: null, brandContent: false, brandOrganic: false, aiLabel: false };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const status = (data: Record<string, unknown>) => (): Response => json({ data, error: { code: 'ok' } });
  const lost = (): Response => {
    throw new TypeError('Network connection lost.');
  };

  /** A fake TikTok: the upload opened, each chunk answered in turn, then each ask about the post. */
  function tiktok({ chunks, asks }: { chunks: readonly (() => Response)[]; asks: readonly (() => Response)[] }): { url: string; body: unknown }[] {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const answers = url === UPLOAD ? chunks : asks;
      const before = calls.filter((call) => call.url === url).length;
      calls.push({ url, body: init.body });
      if (url.endsWith('/video/init/')) return json({ data: { publish_id: POSTED.value.publishId, upload_url: UPLOAD }, error: { code: 'ok' } });
      const answer = answers[before];
      if (!answer) throw new Error(`no answer for ${url}`);
      return answer();
    });
    return calls;
  }
  const taken = (): Response => new Response(null, { status: 206 });
  const asksOf = (calls: readonly { url: string; body: unknown }[]) => calls.filter((call) => call.url === STATUS).map((call) => JSON.parse(String(call.body)) as unknown);
  const post = () => postTikTokClip({ token: 'access-1', fields: FIELDS, clip: patternedClip(TOTAL), askWaitsMs: [0, 0, 0] });

  it.each([
    ['TikTok is already posting it', lost, status({ status: 'PUBLISH_COMPLETE' })],
    ['TikTok names every byte', lost, status({ status: 'PROCESSING_UPLOAD', uploaded_bytes: TOTAL })],
    ['TikTok broke on its own answer, and holds the clip', () => json({ error: { code: 'internal_error' } }, 500), status({ status: 'PROCESSING_UPLOAD', uploaded_bytes: TOTAL })],
  ])('follows the post when %s', async (_, last, ask) => {
    const calls = tiktok({ chunks: [taken, last], asks: [ask] });
    expect(await post()).toEqual(POSTED);
    expect(asksOf(calls)).toEqual([{ publish_id: 'v_pub_file~v2-1.1' }]);
  });

  it('follows a draft the same way', async () => {
    tiktok({ chunks: [taken, lost], asks: [status({ status: 'SEND_TO_USER_INBOX' })] });
    expect(await sendTikTokDraft({ token: 'access-1', clip: patternedClip(TOTAL), askWaitsMs: [0] })).toEqual(POSTED);
  });

  it('asks again while TikTok does not answer or has not counted the clip yet', async () => {
    const calls = tiktok({ chunks: [taken, lost], asks: [lost, status({ status: 'PROCESSING_UPLOAD', uploaded_bytes: 10 * MIB }), status({ status: 'PROCESSING_UPLOAD', uploaded_bytes: TOTAL })] });
    expect(await post()).toEqual(POSTED);
    expect(asksOf(calls)).toHaveLength(3);
  });

  it.each([
    ['holds part of the clip', status({ status: 'PROCESSING_UPLOAD', uploaded_bytes: 10 * MIB })],
    ['names no count while it is still uploading', status({ status: 'PROCESSING_UPLOAD' })],
    ['never answers', lost],
  ])('ends with what the chunk itself met when TikTok %s, after the last wait', async (_, ask) => {
    const calls = tiktok({ chunks: [taken, lost], asks: [ask, ask, ask] });
    expect(await post()).toEqual({ ok: false, error: { kind: 'unreachable', detail: 'Network connection lost.' } });
    expect(asksOf(calls)).toHaveLength(3);
  });

  it.each([
    ['a chunk before the last is lost: TikTok cannot have the clip', [lost], 'unreachable'],
    ['TikTok refuses the last chunk', [taken, () => json({ error: { code: 'invalid_params' } }, 400)], 'rejected'],
  ])('asks nothing when %s', async (_, chunks, kind) => {
    const calls = tiktok({ chunks, asks: [] });
    expect(await post()).toMatchObject({ ok: false, error: { kind } });
    expect(asksOf(calls)).toHaveLength(0);
  });

  it('reads where a post stands even when TikTok writes its count another way', async () => {
    tiktok({ chunks: [], asks: [status({ status: 'PUBLISH_COMPLETE', uploaded_bytes: 'all' })] });
    expect(await tiktokProgress(POSTED.value.publishId, 'access-1')).toMatchObject({ ok: true, value: { state: 'published' } });
  });

  it('asks nothing when the engine’s stream is what failed on the last chunk', async () => {
    const calls = tiktok({ chunks: [taken], asks: [] });
    expect(await postTikTokClip({ token: 'access-1', fields: FIELDS, clip: patternedClip(TOTAL, { failsAt: 15 * MIB }), askWaitsMs: [0] })).toMatchObject({ ok: false });
    expect(asksOf(calls)).toHaveLength(0);
  });
});
