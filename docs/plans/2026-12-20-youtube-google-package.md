# The Google package for the YouTube API review (YT-10, drafts)

Drafts for plan section 8 (`docs/plans/2026-12-20-youtube-official-source.md`). Nothing here is sent. Section 8.1's
rule holds: the reply goes only once Phase 1 is live on production **and** on the reviewer's stack, and every
sentence in it is visible in the screencast. The owner sends; the agent drafts.

Status when drafted (2026-12-20): Phase 1 is built and tested on `claude/youtube-official-source` (YT-1 to YT-9). It
is not merged, not deployed, and not installed on any engine. Production runs `6c4e7e3`.

## 1. What has to happen before anything is sent

Each step needs the owner's word, in this order (`W-209`):

1. GitHub access for the branch, review, and merge.
2. The media service 0.14.0 and the workflow installed on the reviewer's engine (INF-40: it runs 0.9.0), after a
   backup of its n8n database, through `install.sh`.
3. The same on customer zero, after a backup.
4. The dashboard deployed from the Deploy workflow, after 2 and 3. A dashboard ahead of its engine would send a
   YouTube link to an old media service.
5. The screencast recorded on production (section 4), then the reply (section 5).

If step 4 is not done by Tue 2026-12-23, the owner sends the status message in section 3 instead.

## 2. The reviewer's test kit

What the reviewer needs to check the flow on the reviewer's stack:

- A test account on the reviewer organization, with the reviewer's engine connected.
- One YouTube channel the reviewer can connect, holding one video of 3 to 15 minutes, and that video's own file (the
  file uploaded to YouTube).
- A Studio download of the same video, to show the match by duration.
- One link to a public video on another channel, to show the refusal.

## 3. Status message if Phase 1 is late (plan section 8.4)

> Hello,
>
> Thank you for your patience. We are changing how UwUMat9 gets a creator's video: it will use only a file the
> channel's owner provides, checked against the video on their connected channel. This change will be live on
> [DATE]. We will send our full answer and a screencast that day.
>
> Best regards,
> UwU Technologies LLC

Only the date is filled in. No technical detail that is not live goes in it.

## 4. Screencast script (English, 5 to 7 minutes)

Each step names what is on screen. The reply cites the timestamps.

1. **Sign in and connect the channel.** Publishing page, Connect YouTube, the Google consent screen in full, the
   channel shown connected.
2. **One video, by its link.** Long to Shorts, Set up a video. Choose the connected channel, paste a link to one of
   its videos. The ownership check passes.
3. **The owner's file.** Add the video's own file. The upload bar fills. The run's first stage, "Checking your file",
   finishes as an exact match (the byte count is the one YouTube reports for the video).
4. **The run.** Its stages in order: Checking your file, Hearing the video, Choosing the moments, and on to the
   finished clips.
5. **Publishing back.** Publish one clip to the same channel. Show it in YouTube Studio.
6. **Another channel's video.** Paste a link to a video from another channel: the dashboard refuses it before
   anything starts.
7. **A Studio copy.** Repeat step 3 with the Studio download of the same video: matched by its length.

## 5. Reply draft (plan section 8.3)

The numbers follow the questions in Google's email of 2026-12-17. The owner maps them before sending.

> Hello,
>
> "One video, by its link" now needs a connected YouTube channel and a video file provided by that channel's owner.
>
> **1.** UwUMat9 does not retrieve YouTube audiovisual content. The video file comes from the channel's owner, who
> uploads it from the dashboard [timestamp, step 3]. No third-party tool retrieves YouTube content.
>
> **2a.** Before a run starts, we call `videos.list` with `snippet`, `contentDetails`, `status` and `fileDetails` on
> the owner's own OAuth connection. The run starts only when the video belongs to the connected channel
> [timestamp, step 2]. A video from another channel is refused [timestamp, step 6]. The owner's file must match the
> size or the length that `fileDetails` reports, or the run stops [timestamps, steps 3 and 7].
>
> **2b.** The finished clips are published back to the same channel with `videos.insert` [timestamp, step 5]. The
> rest of the API surface we use is the one declared on 2026-12-13.
>
> The screencast: [LINK].
>
> Best regards,
> UwU Technologies LLC

Checks before sending:

- Every sentence has a timestamp.
- Present tense only.
- Data Portability is not mentioned, because it is not live.
- The sentence "we do not use yt-dlp" is not used.

## 6. Privacy page: a proposal, not an edit

The privacy page says (`app/(site)/privacy/page.tsx`, line 62, English only; the page has no Arabic version):

> We do **not** request or store the data your workflows process. When we read your runs, we ask your engine for
> their status and timing only — never for the execution data (the orders, messages and records that passed through
> a run), so it never leaves your engine. The one exception is a clip, and only when you ask: it passes through our
> server from your engine to your own browser when you play or download it, to the platform you chose when you
> press **Publish** …

Once Phase 1 is live, that sentence is no longer complete. Two flows are new:

- The owner's video file passes through our server, from their browser to their own engine.
- The video's sound is sent to our transcription provider (Cloudflare Workers AI) in ten-minute pieces, through our
  server, so its words can be heard.

Proposed addition after "The one exception is a clip, …" (owner's word needed before any edit):

> When you add a YouTube video's own file, it passes through our server from your browser to your engine, in pieces,
> and is not kept on our server. Its sound then passes through our server, in pieces of ten minutes, to our
> transcription provider, Cloudflare Workers AI, so the moments can be chosen from what is said. The file is
> removed from your engine's media service when the run ends.

The same paragraph also names what we read from YouTube for the ownership check (`fileDetails`). It goes in the list
at line 56 under "Publishing accounts".
