import type { SourceLive, SourcePrivacy } from './uploads';

/**
 * ── Whose video it is, as YouTube itself answers (ADR-173) ───────────────────
 *
 * A YouTube video becomes a run's source only when YouTube says the channel the person connected owns it. The
 * person's word (the old rights checkbox) is not asked: `videos.list` is read with the channel's own sign-in, and
 * its `fileDetails` part "can only be retrieved by the video owner" (the videos resource, read 2026-12-20). The
 * file the owner then brings is matched to these details (`OwnerRecord`), by its exact size or its length.
 *
 * Pure: the read is the adapter's (`owned-video.ts`) and the account's (`publishing/accounts.ts`).
 */

/** The owner-only details of a video's original file; null where YouTube did not return them. */
export type OwnedFile = { readonly name: string; readonly sizeBytes: number | null; readonly durationMs: number | null };

/** One video as its owner's sign-in reads it. */
export type OwnedVideo = {
  readonly videoId: string;
  readonly channelId: string;
  readonly live: SourceLive;
  readonly privacy: SourcePrivacy;
  readonly publishedAt: string;
  readonly file: OwnedFile | null;
};

/** What a run keeps of a video its owner brings: what the received file is matched against. */
export type OwnerRecord = {
  readonly videoId: string;
  readonly channelId: string;
  readonly fileName: string;
  readonly fileSizeBytes: number | null;
  readonly durationMs: number | null;
  readonly publishedAt: string;
  readonly privacyStatus: SourcePrivacy;
};

export type OwnershipRefusal = 'no-channel' | 'not-on-channel' | 'owner-unconfirmed' | 'live';

export type Ownership = { readonly ok: true; readonly record: OwnerRecord } | { readonly ok: false; readonly refusal: OwnershipRefusal };

/**
 * The verdict, in the order a person can act on it: connect a channel, pick a video of that channel, wait for
 * YouTube to confirm its owner, wait for a broadcast to end. File details with neither a size nor a length confirm
 * nothing a received file could be matched to, so they are refused as unconfirmed.
 */
export function judgeOwnership(connectedChannelId: string | null, video: OwnedVideo | null): Ownership {
  if (connectedChannelId === null) return { ok: false, refusal: 'no-channel' };
  if (video === null || video.channelId !== connectedChannelId) return { ok: false, refusal: 'not-on-channel' };
  const file = video.file;
  if (file === null || (file.sizeBytes === null && file.durationMs === null)) return { ok: false, refusal: 'owner-unconfirmed' };
  if (video.live !== 'none') return { ok: false, refusal: 'live' };
  return {
    ok: true,
    record: {
      videoId: video.videoId,
      channelId: video.channelId,
      fileName: file.name,
      fileSizeBytes: file.sizeBytes,
      durationMs: file.durationMs,
      publishedAt: video.publishedAt,
      privacyStatus: video.privacy,
    },
  };
}
