# Research: sending a clip to a platform in parts (2026-12-17)

Asked after every Instagram and YouTube upload of a clip of 133–167 MB failed 10–17 s in, as one streamed request
from the Worker (`FixedLengthStream`, `duplex: 'half'`), while about 45 clips under 100 MiB went up and a Facebook Page
video of 144 MB went up in 32 MB windows. Written by the one research subagent of the round (Opus 5.5); every page
below was read on 2026-12-17. Each claim is marked **Confirmed** (a primary source says it), **Inferred** (reasoned
from sources) or **Unknown**. Nothing here is a measurement.

## 1. Cloudflare: is a Worker's outbound request body capped?

- **Confirmed.** A Durable Object's or a Container's outbound body is capped at 100 MiB by default. Workers limits
  page: "limits each HTTP request body sent to an external service by a Durable Object", "through a Container
  outbound handler to 100 MiB by default" (https://developers.cloudflare.com/workers/platform/limits/).
- **Confirmed.** The cap is per request body, not per file. Durable Objects limits page (`dateModified` 2026-11-13):
  "It does not limit the total size of a file uploaded through separate requests."
  (https://developers.cloudflare.com/durable-objects/platform/limits/)
- **Confirmed.** Streaming does not escape it: streaming and chunked transfer encoding "do not bypass the limit on a
  single request body". The advice: "use the destination's multipart or resumable upload API" (same page).
- **Confirmed.** The documented failure is "Requests exceeding this limit can fail with 413 Payload Too Large"
  (same page). Neither page names an error for a body that is cut off mid-stream.
- **Confirmed.** Raising the zone's Maximum Upload Size does not raise it (Workers limits page). The inbound limits
  (100 MB Free and Pro, 200 MB Business) are a separate thing, for requests into a zone.
- **Unknown.** No page says whether a plain Worker's `fetch()` (not a Durable Object, not a Container) is under the
  same cap. No Cloudflare changelog entry and no workerd issue on it was found. opennextjs-cloudflare#1008 is about
  inbound buffering of large uploads, not an outbound cap.
- **Inferred.** Our failures fit a cap of the same kind: every failure is over 100 MiB (133–167 MB), every success is
  under it (54–98 MB), and a 144 MB file sent as 32 MB requests succeeded. A thrown fetch error at 10–17 s, rather
  than a 413, would mean the cut happens while the body streams. This is consistent, not proven.
- **Confirmed.** `FixedLengthStream` sets `Content-Length` and has no size cap of its own beyond a "maximum value of
  `2^53 - 1`"; "An error will occur if too many, or too few bytes are written through the stream."
  (https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/)

## 2. Meta rupload: may a file go in several POSTs?

### Instagram (`rupload.facebook.com/ig-api-upload/<version>/<container-id>`)

Source: https://developers.facebook.com/docs/instagram-platform/content-publishing/resumable-uploads

- **Confirmed.** Headers: `offset` "is set to the first byte being upload, generally `0`"; `file_size` "is set to the
  size of your file in bytes". The example sends the whole file in one POST.
- **Confirmed.** Resuming exists: "The API allows you resume a local file upload operation after a network
  interruption". The page's example: an interrupted container shows `uploading_phase.status` `in_progress` with
  `bytes_transferred` 50002, and the page says "resume your upload in step 2 with offset=50002."
- **Confirmed.** Where Meta stands is read on the Graph API, not on rupload:
  `GET graph.facebook.com/<version>/<container-id>?fields=id,status,status_code,video_status`, field
  `video_status.uploading_phase.bytes_transferred` (spelled with two r's here).
- **Confirmed.** Answers: success `{"success":true,"message":"Upload successful."}`; failure carries `debug_info` with
  `retriable`, `type`, `message` (for example `ProcessingFailedError`).
- **Unknown.** The page never says a file may be sent on purpose as several partial POSTs, gives no part size and
  no maximum file size.

### Facebook Reels (`rupload.facebook.com/video-upload/<version>/<video-id>`)

Source: https://developers.facebook.com/docs/video-api/guides/reels-publishing (example version `v27.0`)

- **Confirmed.** `offset` is "The byte offset of the first byte being uploaded in this request"; `file_size` is the
  total size. The words "in this request" allow a request that starts mid-file.
- **Confirmed.** Resume: "send another POST request to the `/video-upload/video-id` endpoint" "and use the value for
  `upload_phase.bytes_transfered` as the value for `offset`." Status is
  `GET graph.facebook.com/<version>/<video-id>?fields=status` (field spelled `bytes_transfered`, one r; the page also
  mixes `uploading_phase` and `upload_phase`). Success body: `{"success": true}`.
- **Confirmed.** Two errors bear on parts: `OffsetInvalidError` "Request starting offset is invalid", fixed by setting
  `offset` to `bytes_transfered`; and `PartialRequestError` "Partial request (did not match length of file)", fixed by
  "Check the file size and try the upload again."
- **Inferred.** `PartialRequestError` is the warning that matters: a request that ends before `file_size` may be
  refused as partial. The docs describe resuming after a break, never deliberate parts. Whether Meta keeps the bytes
  of a short request (and moves `bytes_transferred`) or throws them away is **Unknown** until it is measured.
- **Unknown.** No part size, no maximum single-request size.
- **Note.** The 144 MB Facebook Page video that succeeded in 32 MB windows: which Meta endpoint carried it was not
  read for this note. If it was the Graph video upload with `upload_phase` start/transfer/finish, that protocol is
  documented as chunked and is not rupload.

## 3. YouTube resumable upload in chunks

Source: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol, with Google's general page
https://developers.google.com/workspace/drive/api/guides/manage-uploads where YouTube's is silent.

- **Confirmed.** "The chunk size must be a multiple of 256 KB." "This restriction does not apply to the last chunk."
- **Confirmed.** Each chunk is a `PUT` to the session URI. `Content-Length` "specifies the size of the chunk";
  `Content-Range` "specifies the bytes in the file", for example `bytes 0-524287/2000000`.
- **Confirmed.** Each chunk but the last: "the API server responds with a `308` (`Resume Incomplete`)", and "the
  `Range` header specifies how many bytes of the file have already been successfully uploaded" (form
  `bytes=0-999999`).
- **Confirmed.** Last chunk: "the server responds with a `201` HTTP response code (`Created`)"; the body is the video
  resource. The YouTube page does not name 200 for the last chunk.
- **Confirmed.** Where a session stands: "send an empty PUT request" with `Content-Range: bytes */CONTENT_LENGTH`. A
  `308` without `Range` means nothing was received; honour `Retry-After` when present.
- **Confirmed.** `404` means the session expired: start a new session from byte 0. `500`, `502`, `503`, `504`: ask
  for the status, then resume from the confirmed byte with backoff.
- **Confirmed.** Lifetime: YouTube's page says only that a session URI "eventually expires". Google's general page:
  "A resumable session URI expires after one week."
- **Confirmed.** YouTube discourages chunks: "This approach is rarely necessary and is actually discouraged because
  it requires additional requests". Google's general page: "Keep the chunk size as large as possible".

## 4. A maximum single request

- **Unknown.** Neither Meta page states a maximum request or file size (only duration, resolution and similar).
- **Unknown.** Google states no maximum chunk size and recommends no fixed size; the only rule is the 256 KiB
  multiple.

## What this means for the fix

- **The cause.** Inferred, not confirmed: a per-request outbound cap near 100 MiB on the Worker, of the kind
  Cloudflare documents for Durable Objects and Containers. The fix that Cloudflare itself names is to keep each request
  under it with the destination's resumable API.
- **YouTube: supported by the docs.** Parts of 32 MiB (33,554,432 bytes = 128 × 256 KiB) are allowed. Per part:
  `PUT <session URI>`, `Content-Length: <part bytes>`, `Content-Range: bytes <first>-<last>/<total>`. Expect `308`
  with `Range: bytes=0-<last>` and continue from `<last>+1` (not from what was sent); the last part answers `201` with
  the video. After a thrown error: `PUT` with `Content-Length: 0` and `Content-Range: bytes */<total>`, then resume.
- **Instagram and Facebook Reels (rupload): not documented as supported.** The docs give per-request `offset`, a
  resume path and a byte count to read, which is enough to try parts, but `PartialRequestError` ("did not match length
  of file") may refuse a short request. Per part, if tried: `POST rupload.facebook.com/<path>/<version>/<id>`,
  `Authorization: OAuth <token>`, `offset: <first byte>`, `file_size: <total>`, `Content-Length: <part bytes>`; then
  read `bytes_transferred` (Instagram) or `bytes_transfered` (Facebook) on graph.facebook.com and send the next part
  from that number. Measure one clip under 100 MiB in two parts before relying on it.
