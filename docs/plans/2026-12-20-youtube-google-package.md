# The Google package for the YouTube API review (YT-10)

Drafts for plan section 8 (`docs/plans/2026-12-20-youtube-official-source.md`). Nothing here is sent. Section 8.1's
rule holds: the reply goes only once every sentence in it is live on production **and** on the reviewer's stack, and is
visible in the screencast. The owner sends; the agent drafts.

**Where it stands (2026-12-24).** The one field is live on production since 05:22 UTC, and the window before a second
run since 07:22 UTC. Eight of the eleven scenes are filmed on that release; scenes 1, 8 and 9 wait for the owner. The review server ran media 0.16.0
then, and runs 0.18.0 since that evening (the sample again: three clips in 6 min 22 s, on `e2ca267d`); it holds
the workflow, and the review workspace holds the sample. Three runs on it ended well there the same morning: two
clips runs, three clips each, in 9 min 14 s and 8 min 51 s, and one StoryX run, eight stories in 9 min 48 s.

## 1. What has to happen before anything is sent

1. **Done:** the merges, the installation on the review server after a backup of its n8n database, the Deploy, and a whole
   run seen in the review workspace. The production measurement of 2026-12-23 stands: 2777 s on YouTube against 2776.131 s
   in the Studio file, 869 ms apart, inside the one-second limit.
2. **Done (07:22 UTC, `6363dd0c`): the release that carries the last four changes is live.** The mends of the two reviews (`CL-284` to `CL-286`), the
   watch that asks YouTube nothing while automation is closed (ADR-214), and the window before a second run (ADR-216).
3. **The owner's word on the privacy sentences** of section 6, then they go live.
4. **The screencast** recorded on production (section 4).
5. The letter read once more against the live commit, its link and times filled in, and sent by the owner.

If 4 is not done by Thursday 24 December, evening, the owner may send the status message in section 3 first.

Customer zero is not one of these steps: the run is handed the same numbers by either version of the media service.

## 2. The reviewer's test kit

What the reviewer has in the review workspace, on the page of ADR-211 (one field, one button):

- The test account of the reply of 13 December, with the reviewer's engine and its channel connected.
- **A sample, ready in the field** ("Sample video, already on the server"): the owner's own file of one video on that
  channel, put on the automation server beforehand. "Process video" starts a whole run with nothing to upload, and the
  same three ownership checks run on it.
- On a browser's first visit a short tour opens over the page; "Skip" closes it.
- StoryX from its own tab, on the same sample. While another run of that video waits or works, a window says so first.
- For a run on an added file: that video's original file, or its YouTube Studio download with its name unchanged, which
  is matched by its title and its length.
- For the refusal: the file of any video that is not on the connected channel. Nothing starts.

**Nobody presses "Disconnect" in that workspace.** The sample is tied to the channel's row, and a channel connected again
after that is a new row.

There is no link to paste and no channel to choose. The search walks every connected channel.

## 3. Status message, if the screencast is late (plan section 8.4)

> Hello,
>
> Thank you for your message of 17 December. We have changed how UwUMat9 gets a creator's video. It now uses only the
> video's own file, checked against the video on the connected channel, and no video is fetched from a YouTube link. The
> change is live.
>
> We are recording the screencast you asked for. We will send it with our full answer by 28 December 2026.
>
> Best regards,
> UwU Technologies LLC

Every sentence of it is true on production since 2026-12-24, 05:22 UTC. The date is the owner's to change before sending.

## 4. Screencast script (English, about six minutes)

Recorded in the review workspace, on production, once step 2 of section 1 is live. English captions on the picture, no
voice; the address bar is visible in every scene that has one; a scene that is sped up says so. The reply cites the times.

1. **The service.** A title card, then the address bar on the dashboard: UwUMat9, the project, the day, production.
2. **Connect the channel.** Publishing, "Connect" for YouTube, Google's consent screen in full, the channel shown as
   connected. The channel stays connected before the scene: signing in again renews the same row. OAuth 2.0,
   `channels.list`.
3. **The one field.** Long to Shorts, "Clips from one video", its ways opened once. A video comes only from its own file;
   there is no link field.
4. **A file that is not on the channel.** The sample is taken out of the field with its ×, another video's file is chosen,
   and refused with the reason. Nothing started.
5. **The video's own file.** Chosen and recognised, "On your channel": `channels.list`, `playlistItems.list`,
   `videos.list` with `fileDetails`.
6. **"Process video".** The press asks `videos.list` once more who owns the video. Then the upload, and the stages one
   after the other. From the upload to the finished clips no YouTube endpoint is called.
7. **The sample.** The page is loaded again and the sample stands ready. Started with the same button; since the run of
   scene 6 is still going, the page says so and asks first, and the new run waits its turn.
8. **History, and publishing.** A finished clip plays. Its card says "The writer wrote its words and set each platform's
   options. Read them, then send." The publish window opens with "Review and publish"; the filled-in text is shown, a
   cover is chosen, and only then is it published, as private: `videoCategories.list`, `i18nLanguages.list`,
   `videos.insert`, `videos.list` with `status`, and `thumbnails.set` for the chosen cover.
9. **YouTube Studio.** The clip is there, private.
10. **StoryX.** The same field and the same checks from the "StoryX" tab, then finished stories.
11. **Full automation.** With YouTube marked "Soon": not available for YouTube channels.

What the scenes need: the owner at the computer for the Google sign-in of scene 2, and their word for scene 8's one
private publication; a second file for scene 4; a real upload for scenes 5 and 6; two finished runs, clips and StoryX,
before the day (both exist since 2026-12-24).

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
- Clips and StoryX are made from the video’s own file, which a member of the workspace that connected the channel adds.
- The box “This video is mine, or I have the right to reuse it.” no longer exists for YouTube videos.
- Full automation is not available for YouTube channels.

This message replaces items 3 and 5 of our email of 13 December.

### 1. Screencast

The screencast is in English. It was recorded on our production service, in the test account you have.

**How a video is retrieved, processed and turned into clips or StoryX**

- The user connects their YouTube channel.
- In “Clips from one video” the user adds the video’s own file. UwUMat9 looks on the connected channel for the video that this file belongs to. If there is none, nothing starts.
- The user presses “Process video”. UwUMat9 asks YouTube again whether the connected channel owns that video. The file then passes through our server to the user’s own automation server, and our server keeps none of it.
- The automation server checks the file’s size or length against what YouTube reported. Then it chooses the moments, cuts them, and renders vertical clips with captions.

StoryX follows the same steps, from its own tab.

**What is called at each stage**

- Connecting the channel: Google OAuth 2.0 (the sign-in, renewing its token, and withdrawing it when the channel is disconnected or its access has stopped working) and channels.list (part=snippet).
- Finding the video of a file, and listing “Channel videos”: channels.list (part=contentDetails), playlistItems.list (part=contentDetails,snippet) and videos.list (part=snippet,contentDetails,status, with fileDetails while a file is being matched).
- Checking who owns the video, when a run starts: videos.list (part=snippet,status,fileDetails,contentDetails). The fileDetails part is new since our list of 13 December.
- Keeping that list current: videos.list (part=snippet,contentDetails,status) before the data is 30 days old. A video that YouTube no longer returns at that check is deleted from it.
- Keeping a connected channel’s name, handle and picture current: channels.list (part=snippet), at least every 15 days, and daily while a channel has no picture yet.
- Showing a channel’s picture and a video’s picture in the dashboard: their public images, from yt3.ggpht.com or yt3.googleusercontent.com, and from i.ytimg.com.
- Receiving the file and checking it, choosing the moments, cutting and rendering: no YouTube endpoint. Our media service does this on the user’s own server, with ffmpeg.
- Turning the video’s speech into text: no YouTube endpoint. Cloudflare Workers AI (Whisper) receives the sound in pieces, through our server, which keeps none of it.
- Writing for the finished clips and stories: no YouTube endpoint. The Google Gemini API. For each clip it writes the line shown on the clip and a draft of its post text for the accounts the user chose, except TikTok; for a clip with a presenter in the picture it also makes a thumbnail, which is kept beside the clip on the user’s server. For each story it writes the line shown on the story. When the user asks in the publish window, it also writes new post text or paints a cover. It receives a small copy of the clip, the clip’s sound with its caption lines, or one frame of it, through our server, and nothing that came from YouTube’s API. A clip of such a run is published only when the user publishes it.
- Publishing: videoCategories.list and i18nLanguages.list fill in the form, videos.insert uploads the clip, videos.list (part=status) follows it until it is processed, and thumbnails.set sets its cover when the user chose one.

**How the clips are displayed and published**

- Finished clips are under “History”. The user plays them, chooses where each one goes, and publishes it. The published clip is shown in YouTube Studio.

### 2. Retrieval and ownership

**How the audiovisual content of a pasted link is retrieved**

It is not retrieved from YouTube. No video or audio is downloaded or streamed from YouTube; a member of the workspace adds the file. Until 20 December 2026, the user’s automation server fetched the video from its link. That route is closed, and the page has no field for a link.

**What verifies ownership beyond the checkbox**

YouTube’s own answer decides, not the user’s word.

1. The user connects the channel through Google OAuth, and only the videos of a connected channel are considered.
2. videos.list, called with that channel’s own token, must return the video with the connected channel’s id and with fileDetails, which YouTube returns only to the video’s owner. Otherwise nothing starts.
3. The file must match what YouTube reported: the same size in bytes or, for a copy such as the one YouTube Studio gives, the video’s title as its name and a length within one second. Our server decides this before the run starts, and the automation server checks the size or the length of the file itself once it has arrived. Any other file stops before any clip is made.

Two more limits protect these checks:

- The decisions are made on our server and on the automation server, never in the browser. An uploaded file is accepted only for a video that passed check 2, at the size that was checked, and only from a signed-in member of the workspace that started the run.
- Our media service on the automation server refuses to fetch from YouTube addresses, so a link cannot be used to fetch a video.

### 3. What comes next

None of this is available to our users today. The page marks these ways “Soon”, and shows the first of them only to a visitor in those countries.

- **In the EU, Switzerland and the UK**, we are building a path with Google’s Data Portability API. The channel’s owner will agree, on Google’s own consent screen, to share a copy of their public videos. It stays locked until Google approves the scope for it, and we have not submitted that scope for verification yet. Once it is approved, we will record this path too, as a real run from the first step to the finished clips, and send you the screencast.
- **Everywhere else**, the owner will also be able to bring the file from a OneDrive or Dropbox folder, by choosing it in Google Drive, or from a Google Takeout export.

In each of these the file will come from its owner, and the checks above will still apply.

The test account and its connected channel are the same as in our message of 13 December. A sample is ready in it, so you can finish a run yourselves without a file of your own: open “Workflows”, then “Long to Shorts”, close the short tour if it opens, and press “Process video”. A run on it takes about ten to fifteen minutes. To make StoryX from it too, open the “StoryX” tab and press the same button. If a run of this video is still going, the page says so and asks first, and the new run then waits its turn. The sample is the channel owner’s own file of one video on the connected channel. We placed it on the automation server ourselves, so it is not uploaded, and it passes the same three ownership checks as any other file. Only the test account has it; every other user brings their own file.

Best regards,
UwU Technologies LLC

---

### What each line stands on

Two readers checked the letter independently on 2026-12-24 (workflow run `wf_ff52af3a-a87`: 48 sentences against the code,
48 items against the pages and the privacy text). None was wholly false; fourteen were true only in part and are reworded
above.

| Line of the letter | Why it reads so | Code |
|---|---|---|
| “which a member of the workspace that connected the channel adds” | the code cannot tell the owner from another member with `workflows.manage` | `api/clips/[run]/source/route.ts:71` |
| “checks the file’s size or length against what YouTube reported” | the title is matched on our server only | `addons/media/uwu_media/clips/verify.py:69-96` |
| OAuth: “renewing its token, and withdrawing it…” | token renewal and revocation were not named | `lib/youtube/google.ts:139,159`, `lib/publishing/freshness.ts` |
| “no longer returns at that check” | a video is deleted at the 25-day reread, not at once | `lib/automation/kept-facts.ts:169-170` |
| the channel’s name, handle and picture, “at least every 15 days, and daily while a channel has no picture yet” | a call no person starts; it is due after 14 days since ADR-214 | `lib/publishing/identity.ts` (`IDENTITY_DUE_AFTER_MS`), `lib/youtube/videos.ts:86` |
| the two picture hosts beside i.ytimg.com | our server fetches the channel’s picture too | `lib/publishing/account-picture-url.ts:12`, `content-repost/video-picture.ts` |
| “Receiving the file and checking it” | adding a file starts the search, which calls YouTube; the letter says so four points above | `long-to-shorts/source-field-model.ts` (`searchFor`) |
| Whisper “through our server, which keeps none of it” | the sound goes from the automation server through our gateway | `api/engine-model/route.ts`, `lib/engine-model/gateway.ts`, `lib/transcription/workers-ai.ts:69` |
| the Gemini point, whole | a story gets the line only; TikTok gets no draft; a clip framed on its scene gets no thumbnail, and the thumbnail is kept on the user’s server and not yet shown; on request it writes new words or paints a cover; Gemini also hears the clip | `lib/automation/clip-words.ts:50`, `conductor.ts:287,309`, `addons/media/uwu_media/kinds/clips.py:686`, `workflows/editor-actions.ts:117,195,227`, `lib/automation/hooks.ts:85` |
| “thumbnails.set sets its cover when the user chose one” | the default sends no picture | `workflows/publish/cover-model.ts:25,143-149` |
| “The published clip” | a clip over three minutes is not a Short | `lib/publishing/channels/youtube.ts:23-24` |
| “No video or audio is downloaded or streamed” | thumbnails and channel pictures are fetched | `content-repost/video-picture.ts:36`, `lib/publishing/account-picture.ts:41` |
| “The decisions are made … never in the browser” | the name, size and length judged before the start come from the browser | `long-to-shorts/source-field-model.ts:82` |
| “An uploaded file is accepted only …” | the sample is not uploaded | `api/clips/[run]/source/route.ts:127`, `addons/media/uwu_media/intake.py` (`take_ready`) |
| “Our media service on the automation server refuses to fetch from YouTube addresses” | the refusal is the media service’s, in front of yt-dlp | `addons/media/uwu_media/clips/youtube.py:125` |
| “shows the first of them only to a visitor in those countries” | a reviewer elsewhere does not see that way listed | `content-repost/automatic.ts` (`doorsFor`) |
| “we have not submitted that scope for verification yet” | the owner’s word of 23 December: saved on the consent screen, not submitted | the project’s record |
| “will come … will still apply” | none of those ways is built | `content-repost/doors.ts` |
| “close the short tour if it opens” | on a browser’s first visit a tour opens over the page | `long-to-shorts-view.tsx:138-145`, `components/tour/Tour.tsx:135` |
| “the page says so and asks first, and the new run then waits its turn” | a second run of a video whose run waits or works starts only on the person’s own word (ADR-216, the owner’s order of 24 December) | `workflows/clips-actions.ts` (`videoInQueue`), `long-to-shorts/use-one-video.ts` |
| “about ten to fifteen minutes” | on production, 24 December: 9 min 14 s, 8 min 51 s and 9 min 48 s early in the day; about 12 and 13 minutes later, when the speech model answered slower | engine runs 250, 320, 375, 458 and 663 |
| the sample: “We placed it … three ownership checks” | a sample run passes checks 1, 2 and 3 and is not uploaded | `clips-actions.ts:251,266,304`, `owner_file.py:58-73`, `verify.py:81` |
| “Only the test account has it” | nothing in the code limits it; production holds one install with a sample, the review workspace’s (read 24 December 05:27 UTC) | `workflow_installs.config` |
| “Until 20 December 2026 …” | the register: both servers moved to media 0.14.0 that day (`CL-197`); the code cannot show it | `ISSUES.md` |

Every endpoint the letter names is one the code calls, with the parts it names (`lib/youtube/uploads.ts:99,132,186`,
`owned-video.ts:25`, `videos.ts:86,278,283`, `categories.ts:41`, `languages.ts:43`).

### Before it goes out

- The release of section 1, step 2, live; the names read again in it, letter by letter: "Clips from one video", "Process
  video", "Channel videos", "History", "Soon", "Workflows", "Long to Shorts", "StoryX".
- "we have not submitted that scope for verification yet": the project's record of 2026-12-23 says the scope is saved on
  the consent screen and not submitted. True only while that stands.
- The privacy and cookie pages live with every approved change, naming every kind of data the letter names.
- The sentence "we do not use yt-dlp" is not used. The old lane still stands in the tree, refused in front of it
  (`addons/media/uwu_media/clips/youtube.py`).
- The screencast's link and times.

## 6. The privacy page

**Done, at the owner's word.** 2026-12-20: what passes through our server, the video's details read before clips are made,
Cloudflare named for transcription (`PRD-60`). 2026-12-24: the writer works on every clip and story (`CL-280`), the
file's name and size (`CL-282`), the browser's own storage in the cookie policy (`CL-283`), drafts (`CL-284`). Both
languages, every time.

**Said in full since 2026-12-24, at the owner's word of 19:48 UTC** (`PRD-70` → `CL-303`). The independent check found
four places where the page said less than the code does:

1. Section 5, first point: what the connection is used for left out three uses: confirming with YouTube that a video is
   the channel's before a run starts, filling in the publish form (YouTube's categories and languages), and setting the
   cover a person chose.
2. Section 2, "Your channel's videos": our server fetches a video's public thumbnail from YouTube's picture server to show
   it, and does not store it.
3. Sections 5 and 7, "Disconnect", and the data deletion page: they left out that Disconnect also deletes a YouTube
   channel's name, handle and picture address, the list of its videos and the automation that takes them. Section 7
   already said so for a channel whose access stopped.
4. Section 2, "Workflows and runs": the id of the video a run was made from stays with the run and is deleted with it
   (`PRD-68`).
