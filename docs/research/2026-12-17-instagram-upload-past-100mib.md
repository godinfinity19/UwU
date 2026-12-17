# Research: an Instagram upload past one request (2026-12-17, later)

Asked after the first fix of `BUG-61` (ADR-171) went live on `aaa7587`: clip 1 of run 1126 (144,079,417 bytes)
reached YouTube in two stretches, while its Instagram upload failed twice. The Worker logged
`malformed: Invalid input: expected true`: Meta answered the first request, 99,614,720 bytes declared as such with
`offset: 0` and `file_size: 144079417`, with a 2xx that held no `success`, and the bytes it held after it were not
the stretch's end, or could not be read.

Two kinds of source below. **Read by me** means I opened the page in the built-in browser on 2026-12-17 and read the
words myself. **The agent's word** means the one research subagent of this step (Opus 5.5, medium) reported it, and
I did not open the source; it is a claim until someone does. Each claim is also marked **Confirmed** (a primary
source says it), **Inferred** or **Unknown**.

## 1. What Meta's pages say about resuming an upload

- **Confirmed, read by me.** Instagram's "Upload Video to Meta Servers" page (Updated Mar 15, 2026) says the API
  lets you "resume a local file upload operation after a network interruption or other transmission failure". Its
  example of an interrupted container reads `uploading_phase: {status: "in_progress", bytes_transferred: 50002}` and
  says to resume in step 2 with `offset=50002`.
- **Confirmed, read by me.** The same page reads the status with
  `GET /<container>?fields=id,status,status_code,video_status`, and says `offset` "is set to the first byte being
  upload, generally 0".
- **Confirmed, read by me.** A success is `{"success":true,"message":"Upload successful."}`; a failure is
  `{"debug_info":{"retriable":false,"type":"ProcessingFailedError","message":"Request processing failed"}}`.
- **Unknown.** No Meta page says how the upload answers a request whose declared length is shorter than the file,
  or what it keeps of a request that was cut. The measurement above says it does not take a short one.
- **Inferred.** A request declared to the file's end and cut part way is the case the page describes ("a network
  interruption"), so it is the one shape with a documented way to go on. This is what ADR-171's amendment builds.

## 2. Instagram's own caps

- **Confirmed, read by me.** The IG User Media reference: a Reel runs 3 seconds to 15 minutes, its file is 300 MB at
  most, its bitrate under 25 Mbps (VBR); a story video runs up to 60 seconds, its file 100 MB at most. Neither cap is
  in `lib/publishing/options/limits.ts` yet (`W-197`).

## 3. What other code does (the agent's word)

- **Unknown, the agent's word.** No public code was found that resumes an `ig-api-upload` from an `offset` other
  than 0. One report says `bytes_transferred` stays 0 for an upload by `file_url`.
- **Confirmed, the agent's word.** Postiz posts Instagram video by `video_url` (a public address Meta fetches). The
  n8n Facebook Graph node has no resumable upload.
- **Confirmed, the agent's word.** The Graph API's own resumable upload (an upload session and a file handle) is not
  taken by an Instagram container.
- **Unknown, the agent's word.** Cloudflare documents the 100 MiB cap on an outbound request body for a Durable
  Object and a Container only; what the receiving server sees when a Worker's request body fails part way is not
  documented.

## 4. The ranking it came back with (the agent's word), and what was done

1. A smaller file per request, the strongest evidence (every upload under 100 MB went). Not possible for one clip
   without a smaller rendition: an engine change with a picture cost, the owner's call.
2. `video_url` or `file_url` with a short-lived address of ours. Meta fetches the file; nothing passes through the
   Worker. ADR-108 keeps clips off public addresses, so this is the owner's call, with the privacy policy read first.
3. Resuming after an interruption, the weakest evidence, but documented by Meta and inside ADR-108. **Built** (ADR-171
   amended, `lib/meta/rupload.ts`) because it needs no decision of the owner's and fails safe: a container nobody
   publishes expires, and the failure's words now say what Meta holds. Unmeasured until clip 1 is sent again.

## 5. Disclosure

The agent made two `gh api` calls listing the public `inovector/mixpost` repository's tree. The `gh` credential stored
on the owner's machine may have been sent with them to GitHub's API. Nothing else of the owner's left the machine.
