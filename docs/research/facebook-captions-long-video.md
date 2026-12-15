# Facebook: long vertical clips and caption files (research, 2026-12-15)

> For PRD-37 (Facebook refuses clips outside 3–90 s) and the Facebook subtitle and translation fields of the publish
> window. It builds on `publish-options-by-platform.md` (rows "Caption files" and "Translations") and
> `publish-options-second-round.md`, and does not repeat them. (V) = read on Meta's own page on 2026-12-15, URL given;
> (U) = no official page settles it. Written by the session's one research reader (Opus 5.5) and saved as it reported
> it; a claim the build leans on is re-read by the session before it is built on.

## 1. A 3–4 minute vertical video on a Page

- **Page Reels stay at 3–90 s.** The duration row reads "3 to 90 seconds. A reel published as a story on a Facebook Page
  can not exceed 60 seconds". Error 1363128 reads "Reels duration must be between 3 and 90 seconds". The page says
  nothing about longer Reels. (V) https://developers.facebook.com/documentation/video-api/guides/reels-publishing
- **The route: `POST /{page-id}/videos`.** "When posting to this edge, a Video will be created." It needs a Page token
  from a person with the `CREATE_CONTENT` task, plus `pages_manage_posts`, `pages_read_engagement` and
  `pages_show_list`. Reference v27.0. (V) https://developers.facebook.com/docs/graph-api/reference/page/videos/
- **Ways to upload, as the reference names them:**
  - `file_url` ("Cannot be used with `upload_phase`"). This needs a public URL, which we never hand out (ADR-108).
  - `source` as form data.
  - Chunked: `upload_phase` = start | transfer | finish | cancel, `file_size`, `upload_session_id`, `start_offset`,
    `end_offset`, and `video_file_chunk` ("required during `transfer`", form data). The answer carries `video_id`,
    `upload_session_id`, `start_offset` and `end_offset`. (V) same reference. The chunk size and the order of the steps
    are not on the reference page (U).
- **Meta's publishing guide uses the Resumable Upload API.** `POST /{APP_ID}/uploads` with `file_name`, `file_length`
  and `file_type` answers `upload:<SESSION>`; `POST /upload:<SESSION>` with `Authorization: OAuth <USER_ACCESS_TOKEN>`
  and `file_offset: 0` answers the handle `h`; then `POST https://graph-video.facebook.com/v27.0/{PAGE_ID}/videos` with
  `title`, `description` and `fbuploader_video_file_chunk=<h>`. A broken upload resumes with `GET /upload:<SESSION>` →
  `file_offset`. **It requires a User access token**, and we store only Page tokens.
  (V) https://developers.facebook.com/docs/video-api/guides/publishing and https://developers.facebook.com/docs/graph-api/guides/upload
- **Limits.** Error 1363026: "The maximum length for a video is 40 minutes". Error 1363023: "The maximum size for a
  video is 2 GB". The minimums are 1 second and 1 KB. (V) https://developers.facebook.com/documentation/video-api/reference/error-codes .
  `VideoUploadLimits` has `length` (unsigned int32) and `size` (integer); its page does not say which node carries it or
  in what units (V) https://developers.facebook.com/docs/graph-api/reference/video-upload-limits/ ; that it is read as
  `Page.video_upload_limits` is (U).
- **Fields on `videos` that matter here:** `title`, `description`; `published` (default true);
  `scheduled_publish_time` ("between 10 mins and 6 months", where `video_reels` allows 29 days); `thumb` (image data);
  `unpublished_content_type` (SCHEDULED, DRAFT, …); `targeting` and `feed_targeting` (with `locales`); `content_tags`,
  `custom_labels`, `ad_breaks`, `social_actions`, `no_story`, `secret`, `embeddable`; `edit_description_spec`
  (accessibility labels for burned-in text and stickers); `multilingual_data`, `specified_dialect`. (V) Page videos
  reference. No `is_ai_generated`, `place`, `video_state` or Reel field appears there (V). Whether scheduling needs
  `published=false` (U), and whether `unpublished_content_type=DRAFT` is the counterpart of a Reel draft (U).
- **Reel or regular video.** Meta's creators blog, 17 June 2025: "Starting soon, all videos will be shared as reels" and
  "Facebook Reels won't have any length or format restrictions after this change". (V, Meta's own page, not a developer
  page) https://creators.facebook.com/blog/making-it-easier-to-create-videos-on-facebook/?locale=en_US . No developer
  page or changelog read today says that a video posted to `/{page-id}/videos` is shown as a Reel (U); the owner's own
  observation (PRD-37) is that long videos appear as Reels. One unpublished test (`published=false`) settles it.

## 2. Caption files

- `POST /{video_id}/captions` (reference v27.0): `captions_file` ("SRT … File name must be in the format
  filename.locale.srt"), `default_locale` ("Can be set to 'none'"), `locales_to_delete`; "The file size limit for video
  captions is 200K"; the video's owner or someone who manages the Page may send it; errors 482 (that language is already
  on the video), 386 (wrong file name; its example is `filename.en_US.srt`), 385 (format not supported), 387 (upload
  failed); reading returns `data` of VideoCaption. (V) https://developers.facebook.com/docs/graph-api/reference/video/captions/
- One language per file follows from the file name. Several files in one call is not described (U).
- Facebook locales are written `ll_CC` (example en_US); `ar_AR` is listed as Arabic on Meta's Messenger locale list.
  (V) https://developers.facebook.com/documentation/business-messaging/messenger-platform/messenger-profile/supported-locales .
  Which locales the captions edge itself accepts is not listed anywhere (U).
- Whether the edge works on a video made through `video_reels`: neither the Reels guide nor the captions reference says
  (U). On a video made through `/videos` it is the documented edge (V).
- When the file may be sent: no page names a phase (U). The safe order is once `status.processing_phase` is done
  (the reader's inference).
- Facebook's own automatic captions: no field in the `videos` reference, the `video_reels` guide, the captions reference
  or the Page reference turns them on (V that none is listed; U whether one exists elsewhere).

## 3. Translations

- Meta AI translation and dubbing of Reels is a switch in the Facebook composer, for creators with 1,000 followers or
  more; its languages are English, Spanish, Hindi, Portuguese, then Bengali, Tamil, Telugu, Marathi and Kannada, Arabic
  "soon". (V, Meta's creators blog) https://creators.facebook.com/blog/meta-ai-translations?locale=en_US . No developer
  page offers it through the API (U that none exists; none was found).
- What the API offers for translation: caption files, one per locale (section 2, V). On `videos`, `multilingual_data`
  ("multilingual messages and their dialects") and `specified_dialect` ("The default dialect of a multilingual post")
  exist, but their sub-fields are not documented (V that they exist; U how they are used).

## 4. Instagram

- REELS through `/{ig-user-id}/media`: "Duration: 15 mins maximum, 3 seconds minimum", "File size: 300MB maximum";
  aspect ratio 0.01:1 to 10:1 (9:16 recommended), video at most 25 Mbps VBR, 23–60 FPS, H.264 or HEVC; AAC at most
  48 kHz; no field for a caption or subtitle file (`caption` is the post text, 2,200 characters at most).
  (V) https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
- Our 3–4 minute clips under 16 Mbit/s (130–170 MB) fit as they are.

## 5. In our code (as the reader found it)

**(a) Sending a clip over 90 s through `/videos`:**

- `app/src/lib/meta/reels.ts`: `PAGE_REEL_SECONDS = { min: 3, max: 90 }` stays for the Reel path; a Page-video door
  beside `throughPageDoor` (which takes only `'video_reels' | 'video_stories'`) runs the chunked `upload_phase`
  start/transfer/finish on `/{page}/videos`, each transfer a `video_file_chunk` for the window Meta hands back.
  `uploadClip` sends one rupload request and does not fit this; `graphMultipart` (`graph.ts`, 60 s timeout) could carry
  each chunk if its timeout and the `graph-video` host are made choosable (`GRAPH_ORIGIN` is `graph.facebook.com`).
  Finish fields: `title`, `description`, `published` / `scheduled_publish_time`, `targeting`. `GRAPH_VERSION` is
  `v25.0`, while the pages read show v27.0.
- `reelStateOf` and `pageReelProgress` (`reels.ts`) may apply to `/videos` videos too; that `status` works on them is (U).
- `app/src/lib/publishing/channels/facebook.ts`: `fitsPageReel` and `prepare` return `pub.err.length` today; a longer
  clip (up to 40 min) goes through the new door instead, `sendToPage` picking the door by `clip.seconds`. Draft, AI
  label and the A/B test (versions uploaded as `video_reels` drafts) are not fields of `videos`: each is disabled or
  mapped for a long clip. `setReelCover` could give way to `thumb` in the same request (U whether the thumbnails edge
  works on `/videos`).
- `app/src/app/(dashboard)/workflows/clips-publish.tsx`: `PAGE_REEL = { min: 3, max: 90 }` is a second copy of the limit;
  read it from one source and block only past 40 min or 2 GB. `pub.err.length` in `lib/messages.ts` changes with it.
- `app/src/app/(dashboard)/workflows/publish/facebook-panel.tsx` (`FacebookAdvanced`): the AI label, draft and A/B test
  switches know nothing of the clip's length; for a long clip they are disabled with a reason.

**(b) Caption files per language:**

- `catalogue.ts`: `soon('captions')` and `soon('translations')` become `built` once the code exists.
- `options/types.ts` (`FacebookOptions`) gains the chosen locales and the default (`default_locale`, or `'none'`); the
  zod schema in `schema.ts` (`facebookSchema`) follows.
- A new `app/src/lib/meta/captions.ts`: `captions_file` as `clip.ar_AR.srt` (≤ 200K) plus `default_locale`, one call per
  language, after processing, from `advancePageReel` or right after the send.
- The SRT source: the clip's timed words exist only as `captions.ass` in the clip's folder on the server
  (`addons/media/uwu_media/kinds/clips.py`); an SRT has to leave the service through the engine's clip door first, and
  a translation is a model call on our key (ADR-137, ADR-150).
- The clips already carry burned-in Arabic captions, so an `ar_AR` file would show twice for a viewer who turns
  captions on (the owner's call, already noted in the second round).
- `facebook-panel.tsx` (`FacebookAdvanced`): a "Caption languages" group under Advanced.

## Open questions

1. Is a vertical 3–4 minute video posted to `/{page-id}/videos` shown as a Reel? Settled by one unpublished test on the
   owner's Page, with his word.
2. Does the chunked `upload_phase` on `/videos` work with a Page token, and what chunk size does Meta's `end_offset` hand
   back? Or must we ask for and keep a User token for the Resumable Upload API?
3. Does `POST /{video_id}/captions` accept a file on a video made through `video_reels`, and from which processing phase?
4. Is `ar_AR` accepted by the captions edge, and do several locales go in one call?
5. Is `Page.video_upload_limits` readable with a Page token, and in which units?
6. Does `/videos` keep a draft (`unpublished_content_type=DRAFT`) and an AI label, or do these stay Reel-only?
7. Owner: on top of burned-in Arabic, an `ar_AR` file with `default_locale='none'`, or other languages only?
