import type { SourceLive, SourcePrivacy } from './uploads';

/**
 * ── Whose video it is, as YouTube itself answers (ADR-173) ───────────────────
 *
 * A YouTube video becomes a run's source only when YouTube says the channel the person connected owns it. The
 * person's word (the old rights checkbox) is not asked: `videos.list` is read with the channel's own sign-in, and
 * its `fileDetails` part "can only be retrieved by the video owner" (the videos resource, read 2026-12-20). The
 * file the owner then brings is matched to these details (`OwnerRecord`), by its exact size or its length. When
 * the file details carry no length, the one YouTube lists for anyone stands in; it is never proof of ownership.
 *
 * Pure: the read is the adapter's (`owned-video.ts`) and the account's (`publishing/accounts.ts`).
 */

/** The owner-only details of a video's original file; null where YouTube did not return them. */
export type OwnedFile = { readonly name: string; readonly sizeBytes: number | null; readonly durationMs: number | null };

/** One video as its owner's sign-in reads it. */
export type OwnedVideo = {
  readonly videoId: string;
  readonly channelId: string;
  /** the channel's name in the same answer, null when it carries none: a run keeps this one, as old as its title */
  readonly channelTitle: string | null;
  /** one line of at most 200 characters: a Studio download is matched by it, and the run is named by it */
  readonly title: string;
  readonly live: SourceLive;
  readonly privacy: SourcePrivacy;
  readonly publishedAt: string;
  readonly file: OwnedFile | null;
  /** the length YouTube lists for anyone (`contentDetails`), to whole seconds */
  readonly contentDurationMs: number | null;
};

/** Which part of YouTube's answer a record's length was read from. */
export type DurationSource = 'fileDetails' | 'contentDetails';

/** What a run keeps of a video its owner brings: what the received file is matched against. */
export type OwnerRecord = {
  readonly videoId: string;
  readonly channelId: string;
  readonly fileName: string;
  readonly fileSizeBytes: number | null;
  readonly durationMs: number | null;
  /** null beside no length; absent on a record kept before sources were named */
  readonly durationSource?: DurationSource | null;
  readonly publishedAt: string;
  readonly privacyStatus: SourcePrivacy;
};

export type OwnershipRefusal = 'no-channel' | 'not-on-channel' | 'owner-unconfirmed' | 'live';

export type Ownership = { readonly ok: true; readonly record: OwnerRecord } | { readonly ok: false; readonly refusal: OwnershipRefusal };

/** A number a received file can be held to: a positive whole number JSON carries exactly, or none. */
const usable = (value: number | null): number | null => (value !== null && Number.isSafeInteger(value) && value > 0 ? value : null);

/**
 * The verdict, in the order a person can act on it: connect a channel, pick a video of that channel, wait for
 * YouTube to confirm its owner, wait for a broadcast to end. File details with no usable size, beside no length
 * from either part, give nothing a received file could be matched to, so they are refused as unconfirmed.
 */
export function judgeOwnership(connectedChannelId: string | null, video: OwnedVideo | null): Ownership {
  if (connectedChannelId === null) return { ok: false, refusal: 'no-channel' };
  if (video === null || video.channelId !== connectedChannelId) return { ok: false, refusal: 'not-on-channel' };
  const file = video.file;
  if (file === null) return { ok: false, refusal: 'owner-unconfirmed' };
  const sizeBytes = usable(file.sizeBytes);
  const precise = usable(file.durationMs);
  const durationMs = precise ?? usable(video.contentDurationMs);
  if (sizeBytes === null && durationMs === null) return { ok: false, refusal: 'owner-unconfirmed' };
  if (video.live !== 'none') return { ok: false, refusal: 'live' };
  const durationSource: DurationSource | null = durationMs === null ? null : precise === null ? 'contentDetails' : 'fileDetails';
  return {
    ok: true,
    record: {
      videoId: video.videoId,
      channelId: video.channelId,
      fileName: file.name,
      fileSizeBytes: sizeBytes,
      durationMs,
      durationSource,
      publishedAt: video.publishedAt,
      privacyStatus: video.privacy,
    },
  };
}
