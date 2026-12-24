# The Google package for the YouTube API review (YT-10, drafts)

Drafts for plan section 8 (`docs/plans/2026-12-20-youtube-official-source.md`). Nothing here is sent. Section 8.1's
rule holds: the reply goes only once Phase 1 is live on production **and** on the reviewer's stack, and every
sentence in it is visible in the screencast. The owner sends; the agent drafts.

Status when drafted (2026-12-20): Phase 1 is built and tested on `claude/youtube-official-source` (YT-1 to YT-9). It
is not merged, not deployed, and not installed on any engine. Production runs `6c4e7e3`.

## 1. What has to happen before anything is sent

Each step needs the owner's word, in this order (`W-209`):

1. GitHub access for the branch, review, and merge.
2. One installation of the media service 0.15.0 and the workflow on the review server (the reviewer's engine, on
   0.14.0 since 2026-12-20, `CL-197`), after a backup of its n8n database, through `install.sh`.
3. The dashboard deployed from the Deploy workflow, after 2.
4. The screencast recorded on production (section 4), then the reply (section 5).

Customer zero is not one of these steps. It stays on 0.14.0 until its installation is separately authorized, and the
Deploy does not wait for it: it remains compatible, since the run is handed the same two numbers (`fileSizeBytes`,
`durationMs`).

If step 3 is not done by Wed 2026-12-23, the owner sends the status message in section 3 instead.

Evidence so far:

- **Complete: the production measurement.** The leader verified 2777 seconds for the video `NCpd1aaZvQ0` on
  2026-12-23 at 02:57 UTC. The supplied Studio file lasts 2776.131 s: a gap of 869 ms, within the one-second limit.
- **Outstanding:** an actual clips run completed on production from the owner's file, the recording of it, and the
  reply's timestamps.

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
7. **A Studio copy.** Repeat step 3 with the Studio download of the same video. It is matched by its length only if
   YouTube gives a usable duration and the copy's is within one second of it.

## 5. Reply draft (plan section 8.3)

Numbered as Google's email of 2026-12-17 asks (the owner sent the screenshot on 2026-12-20): **1** the screencast, with
its three points; **2** the technical clarification, with its two points. Timestamps are filled in after the recording.

> Hello,
>
> Thank you for the detailed review. Since your message, "One video, by its link" and "Set up this video, Source:
> YouTube" work differently: a YouTube video is now made into clips only from its own file, added by the owner of the
> connected channel it belongs to. The self-attested checkbox is gone, and the step "Where is the video?" now asks
> which connected channel the video is on.
>
> **1. The screencast** ([LINK], in English) shows the whole flow on our production service:
>
> - **How the video is processed.** The user picks their connected channel and pastes the link of one of its videos
>   [mm:ss]. They then add that video's file from their computer [mm:ss]. The file goes to the user's own automation
>   server, where it is matched to the video, its speech is transcribed, the strongest moments are chosen and the
>   clips are cut and rendered [mm:ss].
> - **The endpoints at each stage.** Before anything starts, `videos.list` with `snippet`, `contentDetails`, `status`
>   and `fileDetails`, on the user's own OAuth token, checks that the video belongs to the connected channel and reads
>   its owner-only `fileDetails`. The call returns the original file's size and the video's duration information, as
>   far as YouTube has each [mm:ss]. While the clips are made, the run calls no YouTube Data API method and takes no
>   video or sound from YouTube. The video's public title is read from YouTube's oEmbed address as the run starts, and
>   the run's card shows its public thumbnail [mm:ss]. The speech is transcribed by Cloudflare Workers AI, and cutting
>   and rendering run on the user's server with ffmpeg [mm:ss]. Google Gemini writes a hook line and makes a thumbnail
>   for each clip, from that clip's own sound, words and one frame, unless they are switched off in the workflow
>   [mm:ss]. To publish, `videos.insert` uploads the clip, `videos.list` with `status` follows its processing, and
>   `thumbnails.set` sets its cover [mm:ss]. `channels.list` names the connected channel, and `videoCategories.list`
>   and `i18nLanguages.list` fill in the publishing form, as declared on 2026-12-13.
> - **How the clips are displayed and published.** The clips appear in the run's gallery, where the user plays
>   them, chooses a destination and publishes [mm:ss]. The published Short is shown in YouTube Studio [mm:ss].
>
> **2. Retrieval and ownership**
>
> - **How the audiovisual content is retrieved.** It is not retrieved from YouTube. The video is neither downloaded
>   nor streamed from YouTube: the file is provided by the channel's owner, who uploads it from their own computer
>   [mm:ss].
> - **The safeguards beyond the checkbox.** Three checks run, and the checkbox no longer exists for YouTube:
>   1. The user must connect the YouTube channel through Google OAuth and choose it [mm:ss].
>   2. `videos.list` must return the video with `snippet.channelId` equal to the connected channel, and must return
>      `fileDetails`, which YouTube gives only to the video's owner. A link from any other channel is refused before
>      a run starts. A run starts only with a usable original size or a positive duration [mm:ss].
>   3. The file the user adds must match the original file's exact size in bytes, or the video's duration to within
>      one second. A file that matches neither stops the run. The duration is `fileDetails.durationMs`; when that is
>      unavailable or zero, it is `contentDetails.duration`, which serves only this match and is no proof of
>      ownership. A copy downloaded from YouTube Studio is accepted by its duration when a usable one is available and
>      the copy is within one second of it [mm:ss].
>
> Best regards,
> UwU Technologies LLC

Checks before sending:

- Every sentence has a timestamp.
- Present tense only.
- Data Portability is not mentioned, because it is not live.
- The sentence "we do not use yt-dlp" is not used.
- Every endpoint named is one the code calls (checked 2026-12-20: `videos`, `upload/videos`, `upload/thumbnails/set`,
  `channels`, `videoCategories`, `i18nLanguages`, `playlistItems`).
- **To settle before sending:** whether the reply also names `playlistItems.list`, which fills the Channel videos tab as
  well as the paused automation (`PRD-59`). The screencast does not open that tab.
- The privacy page does not say yet that a run sends each clip's sound, words and frame to Gemini by itself (`PRD-57`).

## 6. Privacy page: done at the owner's word (2026-12-20)

The owner approved the wording on 2026-12-20. The page has an English and an Arabic version, and both were changed;
an earlier draft of this section said the page was English only, which was wrong. The change, in
`app/(site)/privacy/page.tsx`:

- "Last updated" moves to December 20, 2026.
- What leaves the engine: "The one exception is a clip" becomes "Two things do pass through our server, and only
  because you asked." The second is the owner's YouTube file, sent in pieces and not kept; its sound goes to
  Cloudflare Workers AI ten minutes at a time, and only the words and their times come back. The engine deletes the
  file when the run ends, or two days after an upload that was never finished.
- Publishing accounts, YouTube: the video's details read before clips are made (the uploaded file's size and length),
  why, and that they are kept with the run.
- Providers: Cloudflare is named for Workers AI transcription too.

It ships with Phase 1, in the same deploy (`PRD-60`).
