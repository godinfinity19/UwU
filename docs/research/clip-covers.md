# A clip's cover: what each platform takes (2026-11-29)

> Read for phase 3 of the owner's critique of 2026-11-29: "a thumbnail for each clip from a frame of the clip itself,
> professional and cinematic, with words about the clip's topic, made inside the pipeline". Every line below was read
> on the platform's own page on the date given, never from a search summary (ISSUES `ME-186`). What the code already
> does is named from the tree.

## What each platform takes

| Platform | What it takes as a cover | How it reaches the platform | Source |
|---|---|---|---|
| **YouTube** | A **picture**, for a video **and for a Short** | `POST https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=…`, the image as the body (JPEG or PNG, 50 MB at most). For a Short, only once its processing has succeeded (`processingDetails.processingStatus` is `succeeded`), or it may not be applied. About 50 quota units a call. `youtube.upload` is enough, the scope the product already holds, verified (`CL-149`). A `403 forbidden` when the channel may not set custom thumbnails; a `429 uploadRateLimitExceeded` when it set too many lately | Google, *Thumbnails: set*, `developers.google.com/youtube/v3/docs/thumbnails/set`, last updated 2026-11-12, read 2026-11-29 |
| **Instagram** (Reels) | A **picture** (`cover_url`) or a **moment** (`thumb_offset`, ms); with both, the picture wins | `cover_url` is a URL Meta fetches itself ("the image must be on a public server"), accepted on the resumable upload session too; it must meet Meta's Reels cover photo specification | Meta, *IG User Media*, `developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media`, Graph v27.0, read 2026-11-29 |
| **TikTok** (Direct Post) | A **moment** only (`post_info.video_cover_timestamp_ms`); no picture. Unset or invalid: the first frame | In the post's own request | TikTok, *Direct Post*, `developers.tiktok.com/doc/content-posting-api-reference-direct-post`, last updated 2026-11-25, read 2026-11-29 |
| **Facebook** (Page Reels) | A **picture**, already built | The thumbnails edge with the bytes themselves, no public URL (`lib/meta/covers.ts` `setReelCover`, called by `lib/publishing/channels/facebook.ts`); a cover that fails never undoes the Reel | The tree, 2026-11-29 |
| **Pinterest** | A **picture**, already built | In the Pin's own request (`lib/publishing/channels/pinterest.ts`, ADR-121) | The tree, 2026-11-29 |
| **X**, **Snapchat** | None through their APIs as built | — | `cover-model.ts`, ADR-119, ADR-120 |

## What follows for a cinematic cover

- **The picture is made once, on the customer's server, from the clip's own frame** (the media service already draws a
  clip's poster and small copy; ADR-111). The words on it are the writer's, written from the clip alone (ADR-138).
- **YouTube, Facebook and Pinterest take the picture as it is.** YouTube's `thumbnails.set` waits for the upload's
  processing to succeed; the control plane already holds a YouTube publication until its time (ADR-129), so the cover is
  one more step after the upload, and its failure, like Facebook's, never undoes the video.
- **Instagram takes the picture only from a public address.** Two ways, to be chosen in an ADR before it is built:
  1. a short-lived signed address on the control plane (one cover, one container, minutes), streamed from the engine's
     door as a clip is; it breaks the rule "never through a public URL", written for clips that are private until
     published, for an image that is public on Instagram minutes later;
  2. the cover laid in the clip as a frame and named by `thumb_offset`, which changes the clip itself.
- **TikTok takes no picture.** Its cover is a frame of the video: the designed cover reaches TikTok only as a frame laid
  in the clip (way 2 above), or TikTok keeps choosing a moment as today.
- A cover failing never stops a publication: the clip goes out with the platform's own choice, and the page says why.

## What was decided (2026-12-05, ADR-151)

The owner chose a painted scene over a graded frame, and refused Instagram's cover as a moment of the clip ("it shows in
the first second"). So:

- **The picture is painted by Gemini on the control plane, from the frame where the person smiles**, and compared with
  that frame by a second reader before it is handed back. It carries no words: the platforms lay theirs on the top and
  the bottom, and an image model's letters come out wrong. Nothing changes on the customer's server or in n8n.
- **Instagram takes it by way 1:** an address of our own storage signed for 6 hours (a private bucket, `covers`), JPEG
  only, passed as `cover_url` on the container. The clip itself still never goes through a public address.
- **YouTube takes it by `thumbnails.set`** once the Short is processed, before the publication is called published; a
  refusal (403 for a channel that may not set custom thumbnails) is logged and the video keeps YouTube's cover
  (ISSUES `W-157`). Read again on 2026-12-05 (*Method: thumbnails.set*, `developers.google.com/youtube/data/reference/rest/v3/thumbnails/set`,
  last updated 2026-12-03): "including YouTube Shorts", only once `processingDetails.processingStatus` is `succeeded`;
  JPEG or PNG up to 50 MiB; `youtube.upload` among the scopes. The page now names the host
  `youtube.googleapis.com/upload/…`; the code posts to `www.googleapis.com/upload/…`, the host the video upload uses.
- **TikTok takes the smiling moment** (`video_cover_timestamp_ms`), the same frame the cover was painted from.
- Built from these pages, unmeasured live: ISSUES `W-158`.
