# The Google package for the YouTube API review (YT-10, drafts)

Drafts for plan section 8 (`docs/plans/2026-12-20-youtube-official-source.md`). Nothing here is sent. Section 8.1's
rule holds: the reply goes only once Phase 1 is live on production **and** on the reviewer's stack, and every
sentence in it is visible in the screencast. The owner sends; the agent drafts.

Status when drafted (2026-12-20): Phase 1 is built and tested on `claude/youtube-official-source` (YT-1 to YT-9). It
is not merged, not deployed, and not installed on any engine. Production runs `6c4e7e3`.

## 1. What has to happen before anything is sent

In this order (`W-209`). The owner gave the word for the merges, the installs on both servers and the Deploys on
2026-12-23 at 20:26 UTC, and on 2026-12-24 at 00:38 UTC for every finished change that passed its tests
(`OWNER_TASKS` د-٦٤); the leader does the steps:

1. GitHub access for the branch, review, and merge.
2. One installation of the media service 0.16.0 and the workflow on the review server, after a backup of its n8n
   database, through `install.sh` (`OWNER_TASKS` د-٦٤).
3. The dashboard deployed from the Deploy workflow, after 2.
4. The screencast recorded on production (section 4), then the reply (section 5).

Customer zero is not one of these steps. It stays on 0.14.0 until it is installed there after the review server, which the
same word covers, and the Deploy does not wait for it: it remains compatible, since the run is handed the same two
numbers (`fileSizeBytes`, `durationMs`).

If step 3 is not done by Thursday 24 December, evening, the owner sends the status message in section 3 instead.

Evidence so far:

- **Complete: the production measurement.** The leader verified 2777 seconds for the video `NCpd1aaZvQ0` on
  2026-12-23 at 02:57 UTC. The supplied Studio file lasts 2776.131 s: a gap of 869 ms, within the one-second limit.
- **Outstanding:** an actual clips run completed on production from the owner's file, the recording of it, and the
  reply's timestamps.

## 2. The reviewer's test kit

What the reviewer has on the reviewer's stack, on the page of ADR-211 (one field, one button):

- The test account of the reply of 13 December, on the reviewer's organization, with the reviewer's engine and its
  channel connected.
- **A sample, ready in the field** ("Sample video, already on the server"): the owner's own file of one video on that
  channel, put on the media server beforehand. "Process video" starts a whole run with nothing to upload, and the sample
  passes the same checks as any other file.
- For a run on an added file: that video's original file, or its YouTube Studio download with its name unchanged, which
  is matched by its title and its length.
- For the refusal: the file of any video that is not on the connected channel. Nothing starts.

There is no link to paste and no channel to choose. The search walks every connected channel.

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

## 4. Screencast script (English, about six minutes)

Recorded in the reviewer's own workspace, on production, once every line is live and a whole run was seen there. English
captions on the picture, no voice; the address bar is visible in every scene that has one; a scene that is sped up says
so. The reply cites the times.

1. **The service.** A title card, then the address bar on the dashboard: UwUMat9, the project, the day, production.
2. **Connect the channel.** Publishing, Connect YouTube, Google's consent screen in full, the channel connected. OAuth 2.0,
   `channels.list`.
3. **The one field.** Long to Shorts, "Clips from one video", its ways opened once. A video comes only from the file its
   owner provides; there is no link field.
4. **A file that is not on the channel.** Chosen, and refused with the reason. Nothing started.
5. **The video's own file.** Chosen and recognised, "On your channel": `channels.list`, `playlistItems.list`,
   `videos.list` with `fileDetails`.
6. **"Process video".** The upload, then the stages one after the other. From here to the finished clips no YouTube
   endpoint is called.
7. **The sample.** The one that stands ready in this workspace, started with the same button. It passes the same checks.
8. **History, and publishing.** A finished clip plays. Where its words are drafted by Gemini, wait until its card says
   "The writer wrote its words and set each platform's options. Read them, then send.", open the publish window with
   "Review and publish", show the filled-in text, and only then publish, as private: `videoCategories.list`,
   `i18nLanguages.list`, `videos.insert`, `videos.list` with `status`, `thumbnails.set`.
9. **YouTube Studio.** The clip is there, private.
10. **StoryX.** The same field and the same checks, then finished stories.
11. **Full automation.** With YouTube marked "Soon": not available for YouTube channels.

What the scenes need: the owner at the computer for the Google sign-in of scene 2, and their word for scene 8's one
private publication; a second file for scene 4; a real upload for scenes 5 and 6; two finished runs, clips and StoryX,
before the day.

## 5. The reply (plan section 8.3)

Answers Google's email of 2026-12-17 (the owner sent the screenshot on 2026-12-20): the screencast with its three points,
then the technical clarification with its two. The text between the two rules is the letter of 2026-12-24, word for word.

**When it may go out.** Not before both are true:

- every line of it is live, on production and on the reviewer's stack, and was read again in the live commit;
- the screencast is recorded there, opens without a sign-in, and shows every sentence. Its link and its times go in last.

---

Hello,

Thank you for your message of 17 December. It changed how UwUMat9 works with YouTube. Your question about the checkbox showed us a gap: a checkbox does not prove who owns a video. We have rebuilt that part of the product.

Today:

- There is no field for a YouTube link, and no video is fetched from one.
- The user must connect the YouTube channel that the video is on.
- Clips and StoryX are made from the video’s own file, which the channel’s owner provides.
- The box “This video is mine, or I have the right to reuse it.” no longer exists for YouTube videos.
- Full automation is not available for YouTube channels.

This message replaces items 3 and 5 of our email of 13 December.

### 1. Screencast

The screencast is in English. It was recorded on our production service, in the test account you have.

**How a video is retrieved, processed and turned into clips or StoryX**

- The user connects their YouTube channel.
- In “Clips from one video” the user adds the video’s own file. UwUMat9 looks on the connected channel for the video that this file belongs to. If there is none, nothing starts.
- The user presses “Process video”. UwUMat9 asks YouTube again whether the connected channel owns that video. The file then passes through our server to the user’s own automation server, and our server keeps none of it.
- The automation server checks that the file is that video. Then it chooses the moments, cuts them, and renders vertical clips with captions.

StoryX follows the same steps, from its own tab.

**What is called at each stage**

- Connecting the channel: Google OAuth 2.0 and channels.list (part=snippet).
- Finding the video of a file, and listing “Channel videos”: channels.list (part=contentDetails), playlistItems.list (part=contentDetails,snippet) and videos.list (part=snippet,contentDetails,status, with fileDetails while a file is being matched).
- Checking who owns the video, when a run starts: videos.list (part=snippet,status,fileDetails,contentDetails). The fileDetails part is new since our list of 13 December.
- Keeping that list current: videos.list (part=snippet,contentDetails,status) before the data is 30 days old. A video that YouTube no longer returns is deleted from it.
- Showing a video’s picture in the dashboard: its public thumbnail, from i.ytimg.com.
- Adding and checking the file, choosing the moments, cutting and rendering: no YouTube endpoint. Our media service does this on the user’s own server, with ffmpeg.
- Turning speech into text: no YouTube endpoint. Cloudflare Workers AI (Whisper).
- The line shown on each clip, its thumbnail, and a draft of its post text for the accounts the user chose: no YouTube endpoint. The Google Gemini API. A clip of such a run is published only when the user publishes it.
- Publishing: videoCategories.list and i18nLanguages.list fill in the form, videos.insert uploads the clip, videos.list (part=status) follows it until it is processed, and thumbnails.set sets its cover.

**How the clips are displayed and published**

- Finished clips are under “History”. The user plays them, chooses where each one goes, and publishes it. The published Short is shown in YouTube Studio.

### 2. Retrieval and ownership

**How the audiovisual content of a pasted link is retrieved**

It is not retrieved from YouTube. YouTube content is not downloaded or streamed; the channel’s owner provides the file. Until 20 December 2026, the user’s automation server fetched the video from its link. That route is closed, and the page has no field for a link.

**What verifies ownership beyond the checkbox**

YouTube’s own answer decides, not the user’s word.

1. The user connects the channel through Google OAuth, and only the videos of a connected channel are considered.
2. videos.list, called with that channel’s own token, must return the video with the connected channel’s id and with fileDetails, which YouTube returns only to the video’s owner. Otherwise nothing starts.
3. The file must match what YouTube reported: the same size in bytes or, for a copy such as the one YouTube Studio gives, the video’s title as its name and a length within one second. Our server decides this before the run starts, and the automation server checks the size or the length of the file itself once it has arrived. Any other file stops before any clip is made.

Two more limits protect these checks:

- They run on our server and on the automation server, never in the browser. A file is accepted only for a video that passed check 2, at the size that was checked, and only from a signed-in member of the workspace that started the run.
- The automation server refuses YouTube addresses, so a link cannot be used to fetch a video.

### 3. What comes next

None of this is available to our users today. The page marks these ways “Soon”.

- **In the EU, Switzerland and the UK**, we are building a path with Google’s Data Portability API. The channel’s owner will agree, on Google’s own consent screen, to share a copy of their public videos. It stays locked until Google approves the scope for it, and we have not requested that scope yet. Once it is approved, we will record this path too, as a real run from the first step to the finished clips, and send you the screencast.
- **Everywhere else**, the owner will also be able to bring the file from a OneDrive or Dropbox folder, by choosing it in Google Drive, or from a Google Takeout export.

In each of these the file comes from its owner, and the checks above still apply.

The test account and its connected channel are the same as in our message of 13 December. A sample is ready in it, so you can finish a run yourselves without a file of your own: open “Workflows”, then “Long to Shorts”, and press “Process video”. The sample is the owner’s own file of one video on the connected channel, and it passes the same checks as any other file. Only the test account has it; every other user brings their own file.

Best regards,
UwU Technologies LLC

---

### To settle before it goes out

Read against this tree on 2026-12-24. The first four are lines the code does not bear out as they stand; their wording is
the owner's and the leader's.

1. "The line shown on each clip, **its thumbnail**": a clip framed on its scene gets none, and the sample of the test
   account is such a video (`addons/media/uwu_media/kinds/clips.py:686`, ADR-212, `W-287`).
2. "and a draft of its post text **for the accounts the user chose**": TikTok gets no words of ours
   (`app/src/lib/automation/clip-words.ts:50`).
3. "**Adding** and checking the file …: no YouTube endpoint": adding a file is what starts the search, which calls
   `videos.list` with `fileDetails` (`app/src/lib/automation/find-video.ts:90`). The letter says so itself, four points
   above.
4. "What is called at each stage" leaves out two calls that no person starts: `channels.list` (`part=snippet`) every 15
   days for a connected channel (`app/src/lib/publishing/identity.ts:115`), and `playlistItems.list` with `videos.list`
   for a channel whose automation was on before it was locked (`app/src/lib/automation/watch.ts:57-58`).
5. "we are building a path with Google's Data Portability API": nothing of it is in this tree (`doors.ts:26` says
   `soon`). True only while that work has begun; otherwise "we are preparing a path". And the field lists that way only to
   a visitor in the 29 countries (`automatic.ts:33-34`), so a reviewer elsewhere sees "Soon" on the cloud and Takeout.
6. How long a run on the sample takes, from the real run. If it is long, one sentence says so.
7. The page's names, letter by letter, in the live commit. They match this tree: "Clips from one video", "Process video",
   "Channel videos", "History", "Soon", "Workflows", "Long to Shorts".
8. The privacy page is live with the seventh change and names every kind of data the letter names (`CL-280`, `CL-282`, `CL-284`).
9. The sentence "we do not use yt-dlp" is not used.
10. "StoryX follows the same steps, from its own tab" and "press 'Process video'": the two runs of the sample go one
    after the other. A StoryX start is refused while a clips run of the same video waits or works, and the other way
    round (`app/src/app/(dashboard)/workflows/clips-actions.ts`, `videoInQueue`, `PRD-67`). Proposed, beside item 6's
    time: "To try StoryX on it too, wait until the clips run has ended: a video has one run at a time."

Every endpoint the letter names is one the code calls, with the parts it names (read again 2026-12-24:
`lib/youtube/uploads.ts:99,132,186`, `owned-video.ts:25`, `videos.ts:86,278,283`, `categories.ts:41`, `languages.ts:43`).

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
