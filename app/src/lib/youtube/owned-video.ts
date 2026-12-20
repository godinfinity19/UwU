import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';

import { googleErrorOf } from './google';
import { CHANNEL_ID, VIDEO_ID } from './ids';
import type { OwnedFile, OwnedVideo } from './ownership';
import { liveOf, privacyOf } from './uploads';

/**
 * ── One video, as its owner's sign-in reads it (ADR-173) ─────────────────────
 *
 * `videos.list` for one id with the parts the ownership check reads (`ownership.ts`), at 1 unit: `snippet` (the
 * channel and whether it is a broadcast), `status` (who may watch) and `fileDetails`, which "can only be retrieved by
 * the video owner" and writes its size and length as strings (the videos resource, read 2026-12-20). The token
 * travels in a header, never in an address, and nothing here logs an address, a token or a body.
 */

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const PARTS = 'snippet,status,fileDetails';
const FILE_NAME_MAX = 1024;
/** A whole number YouTube writes as a string, below `Number.MAX_SAFE_INTEGER`: bytes or milliseconds. */
const WHOLE = /^\d{1,15}$/;

const answerSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(VIDEO_ID),
        snippet: z.object({ channelId: z.string().regex(CHANNEL_ID), publishedAt: z.iso.datetime({ offset: true }), liveBroadcastContent: z.string().max(40) }),
        status: z.object({ privacyStatus: z.string().max(40) }),
        fileDetails: z
          .object({ fileName: z.string().max(FILE_NAME_MAX).optional(), fileSize: z.string().max(40).optional(), durationMs: z.string().max(40).optional() })
          .optional(),
      }),
    )
    .max(1)
    .optional(),
});

type FileDetails = NonNullable<NonNullable<z.infer<typeof answerSchema>['items']>[number]['fileDetails']>;

const wholeNumber = (text: string | undefined): number | null => (text !== undefined && WHOLE.test(text) ? Number(text) : null);

function fileOf(details: FileDetails | undefined): OwnedFile | null {
  if (details === undefined) return null;
  return { name: details.fileName ?? '', sizeBytes: wholeNumber(details.fileSize), durationMs: wholeNumber(details.durationMs) };
}

/** The video as its owner's sign-in reads it, or null when YouTube does not return it. */
export async function readOwnedVideo(token: string, videoId: string): Promise<PlatformResult<OwnedVideo | null>> {
  if (!VIDEO_ID.test(videoId)) return platformFail({ kind: 'malformed', detail: 'A video id was not one.' });
  const query = new URLSearchParams({ part: PARTS, id: videoId });
  const answer = await platformCall(
    { url: `${YOUTUBE_API}/videos?${query}`, method: 'GET', headers: { authorization: `Bearer ${token}` } },
    answerSchema,
    googleErrorOf,
  );
  if (!answer.ok) return answer;
  const item = answer.value.items?.[0];
  if (item === undefined) return platformOk(null);
  return platformOk({
    videoId: item.id,
    channelId: item.snippet.channelId,
    live: liveOf(item.snippet.liveBroadcastContent),
    privacy: privacyOf(item.status.privacyStatus),
    publishedAt: new Date(item.snippet.publishedAt).toISOString(),
    file: fileOf(item.fileDetails),
  });
}
