import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { tiktokChunkPlan, tiktokPostBody, tiktokDraftBody, isTikTokUpload } = await import('./posting');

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
