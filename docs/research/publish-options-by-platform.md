# What a person can set when a clip is published, platform by platform (2026-11-17)

> **What this is.** Research for the owner's request of 2026-11-17: the publish window gets each platform's own
> fields (he named, for Facebook alone: a better title area, tags, earnings, hashtags, a thumbnail, translation,
> visibility, scheduling and A/B tests), and every other platform gets its own. Gathered by the main session on
> 2026-11-17 from the platforms' own pages. It builds on
> [content-repost-publishing-apis.md](content-repost-publishing-apis.md) (2026-11-10), which covers access, uploads,
> limits, quotas and policy; this file covers only what a person chooses at publish time.
>
> Marks, as in that file: **V** read today on the primary page, **S** third-party only, **U** memory or inference.
> "Prior V" means verified on the primary page in the 2026-11-10 file. Re-read a page before building on a line.

## 1. The matrix

✓ in the platform's API · ✗ not in its API · — not a thing on that platform. The cell's note names the field.

| What the person sets | Facebook Page Reel | Instagram Reel | TikTok | YouTube | X | LinkedIn | Pinterest | Threads | Snapchat |
|---|---|---|---|---|---|---|---|---|---|
| **Title** | ✓ `title` (V) | — caption only (V) | ✓ the caption is `title`, 2,200 (prior V) | ✓ `snippet.title`, 100 (prior V) | — text only; `media.title` on the video card (V) | ✓ `content.media.title` (V) | ✓ `title` (S) | — text only (prior V) | ✓ Saved Story title, 45 (prior V) |
| **Caption / description** | ✓ `description`, hashtags allowed (V) | ✓ `caption`: 2,200 chars, 30 hashtags, 20 @ (V) | ✓ in `title` (prior V) | ✓ `snippet.description`, 5,000 bytes (prior V) | ✓ `text`, 280 (Premium more) (V) | ✓ `commentary`, mentions as `@[Name](urn)` (V) | ✓ `description` (S) | ✓ text, 500 (prior V) | ✓ Spotlight `description`, 160 (prior V) |
| **Hashtags** | in the description (V) | in the caption, at most 30 (V) | in the caption (prior V) | in title or description (U) | in the text (U) | in the commentary (V) | in the description (S) | one `topic_tag`, 1–50 chars (prior V) | in the description (prior V) |
| **Tags / keywords** | ✗ not on the Reels reference (V) | `user_tags`: accounts by username (V) | ✗ (prior V) | ✓ `snippet.tags`, 500 chars in all (V) | `media.tagged_user_ids`, ≤10 (V) | ✗ | ✗ (U) | ✗ | ✗ |
| **Thumbnail / cover** | ✓ but a separate call: `POST /{video_id}/thumbnails` with `source` (≤10 MB) and `is_preferred`, needing `pages_read_user_content` and `pages_manage_engagement` (V) | ✓ `thumb_offset` (a frame, ms) or `cover_url` (a **public** JPEG ≤8 MB; wins over the offset) (V) | ✓ a frame only, `video_cover_timestamp_ms` (prior V) | ✓ `thumbnails.set`, Shorts too since 2026-11-03 (prior V) | `media.preview_media_id` (V; meaning not described) | ✓ `uploadThumbnail` on the Videos API (V) | ✓ `cover_image_url`, `cover_image_data` or `cover_image_key_frame_time` (S) | ✗ | ✗ |
| **Caption files (subtitles)** | ✓ `POST /{video_id}/captions`: SRT named `name.locale.srt`, ≤200 KB, one per language, `default_locale` (V; Reels not named) | ✗ (V) | ✗ | ✓ `captions.insert`, 400 units (prior V) | U | ✓ `uploadCaptions`: one SRT, **English only** (V) | ✗ (U) | ✗ | ✓ `captions` on a Spotlight (prior V) |
| **Translations** | as caption files, one per language (V) | ✗ | ✗ | ✓ `localizations`: title and description per BCP-47 language (V) | ✗ | ✗ | ✗ | ✗ | ✗ |
| **Visibility / audience** | public only for Reels (V, guide); **restrictions** through `targeting`: countries in or out, regions, cities, locales, minimum age 13/15/18/21/25 (V, reference) | ✗ per post: the account is public or private (V) | ✓ `privacy_level`, chosen with **no default**, from the creator's own list (prior V) | ✓ `privacyStatus`: public, unlisted, private (V) | `reply_settings`, `for_super_followers_only`, `nullcast` (V) | ✓ `visibility`; organisation posts can target followers (audience over 300) (V) | board choice (U) | `reply_control`, `allowlisted_country_codes` (prior V) | ✗ |
| **Scheduling** | ✓ native: `video_state=SCHEDULED` + `scheduled_publish_time`, from 10 minutes to 29 days ahead (V) | ✗ (V): the app schedules and must keep to the limit itself | ✗ (prior V) | ✓ native: `publishAt` while private and never published (V) | ✗ (V) | ✗ (V) | U | ✗ (prior V) | ✗ documented (prior V) |
| **A/B test / trial** | ✓ **A/B Testing API**: `POST /{page}/ab_tests`, 2–4 *draft* versions, a control, a goal (`REELS_PLAYS`, `AVG_TIME_WATCHED`, `SHARES`, …), 30 minutes to a week; needs `pages_manage_engagement` and `pages_read_user_content` too (V) | ✓ **trial Reels**: `trial_params.graduation_strategy` `MANUAL` or `SS_PERFORMANCE` (V) | ✗ | ✗ "Test & Compare" is Studio only (U) | ✗ | ✗ | ✗ | ✗ | ✗ |
| **Earnings** | ✗ no per-Reel parameter; `ad_breaks` exists only on the Page *videos* edge (S); earnings follow the Page's eligibility | ✗ | ✗ | ✗ in the Data API (U) | ✗ | ✗ | ✗ | ✗ | ✗ |
| **Collaborators** | ✓ after publishing: `POST /{video_id}/collaborators` with `target_id`, 10 invitations a Page a day (V) | ✓ `collaborators`: up to 3 usernames (V) | ✗ | ✗ | — | ✗ | ✗ | ✗ | ✗ |
| **Location** | ✓ `place`: a Page with a location, found with the Pages Search API (V) | ✓ `location_id`, the same kind of Page (V) | ✗ | ✗ | ✓ `geo.place_id` (V) | ✗ | ✗ | ✓ `location_id` (prior V) | ✗ |
| **AI disclosure** | ✓ `is_ai_generated` (V) | ✓ `is_ai_generated` (V; reels not named) | ✓ `is_aigc` (prior V) | ✓ `containsSyntheticMedia` (V) | ✓ `made_with_ai` (V) | ✗ | ✗ | ✓ `is_made_with_ai` (prior V) | ✗ |
| **Paid partnership** | ✗ for Reels | ✓ `branded_content_sponsor_ids` (≤2) sets `is_paid_partnership` (V) | ✓ `brand_content_toggle`, `brand_organic_toggle` (prior V) | ✓ `paidProductPlacementDetails`, `brandPartner` (prior V) | ✓ `paid_partnership` (V) | ✗ | ✗ | ✗ | ✗ |
| **Comments and remixes** | ✗ | ✗ | ✓ `disable_comment`, `disable_duet`, `disable_stitch`, none ticked by default (prior V) | ✗ in insert (prior U) | ✓ `reply_settings` (V) | reshare: `isReshareDisabledByAuthor`; comments: Social Metadata API (V) | ✗ | ✓ `reply_control`, `enable_reply_approvals` (prior V) | ✗ |
| **Draft** | ✓ `video_state=DRAFT` (V) | ✗ | the inbox flow (prior V) | private (V) | ✗ | ✗ at creation (V) | ✗ | ✗ | ✗ |
| **Its own** | — | `share_to_feed`; `audio_name`, renamed once (V) | `brand_*`, the creator's nickname shown, music confirmation (prior V) | `categoryId`, `selfDeclaredMadeForKids`, `license`, `embeddable`, `publicStatsViewable`, playlists (V, prior V) | `community_id` (V) | `feedDistribution` (V) | `board_id`, `link`, `alt_text` (S) | `crossreshare_to_ig`, `is_spoiler_media` (prior V) | link sticker (prior V) |

## 2. Facebook, the owner's list, one by one

| He asked for | What Facebook's API gives | Source |
|---|---|---|
| A title area | `title` and `description` on the Reel's finish call; hashtags inside the description | V, Reels guide and reference |
| Tags | No tag field for Reels. The reference lists none, and the guide none | V |
| Earnings | No per-Reel parameter. Facebook's Content Monetization follows the Page's eligibility | S, no Meta page found |
| Hashtags | Inside the description | V |
| Thumbnail | `POST /{video_id}/thumbnails` (`source` image ≤10 MB, `is_preferred=true`), with two permissions the product does not ask for today | V, Video Thumbnails reference |
| Translation | Caption files per language on `/{video_id}/captions` (SRT). The clips' words exist only as the burned-in `captions.ass` in a clip's working folder (`addons/media/uwu_media/kinds/clips.py`), and translating them needs a model | V; the file from this repo |
| Visibility | Reels are public; the audience can be restricted by country and minimum age (`targeting`) | V, guide and reference |
| Scheduling | Native, 10 minutes to 29 days ahead | V |
| A/B tests | The A/B Testing API: 2–4 draft versions of the Reel, a goal, 30 minutes to a week; the same two extra permissions | V |

**The two permissions.** `pages_read_user_content` and `pages_manage_engagement` open both the thumbnail and the A/B
test. Today the sign-in asks for six (`lib/publishing/scopes.ts`); adding two is a change to the "Publish to Page and
Instagram" configuration in the Meta app, a new sign-in for every connected Page, and two more permissions to show at
App Review.

## 3. What follows for the product (inference, U)

- **Facebook and Instagram are built** (ADR-108), so every ✓ in their two columns that fits the six permissions can be
  built now: title, description, hashtags, audience restrictions, AI disclosure, draft and native scheduling for a Page
  Reel; caption, share to feed, collaborators, people tags, a frame for the cover, the audio's name, a trial Reel and AI
  disclosure for Instagram.
- **Instagram has no scheduling**, so a scheduled Instagram Reel needs our own scheduler: at the time, the server takes
  the clip from the engine and publishes it, which needs the engine reachable then. A container expires in 24 hours,
  so nothing can be uploaded days ahead.
- **A cover image of the person's own** works on Facebook through the thumbnails call (after the two permissions), and
  on Instagram only as a public URL, which the product does not hand out (ADR-108). A frame of the clip works on both:
  Instagram takes its offset, Facebook an image of it.
- **Location** needs the Pages Search API to find a place's Page; access to it was not checked (U).
- **Earnings, and tags on Facebook**, are not in the API: the honest window says so instead of drawing a control.
- **The seven other platforms** have no client yet (`lib/publishing/platforms.ts`); their columns are what each will
  ask for once it has one.

## Sources (read 2026-11-17)

- Facebook Reels publishing guide: https://developers.facebook.com/docs/video-api/guides/reels-publishing
- Page Video Reels reference (v27.0): https://developers.facebook.com/docs/graph-api/reference/page/video_reels/
- Video Thumbnails reference (v27.0): https://developers.facebook.com/docs/graph-api/reference/video/thumbnails/
- Video Captions reference (v27.0): https://developers.facebook.com/docs/graph-api/reference/video/captions/
- A/B Testing API for Reels and Videos: https://developers.facebook.com/docs/video-api/ab-testing
- IG User Media reference (v27.0): https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md
- X, create a post: https://docs.x.com/x-api/posts/create-post
- LinkedIn Posts API (2026-10): https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api
- LinkedIn Videos API (2026-10): https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api
- YouTube videos resource: https://developers.google.com/youtube/v3/docs/videos
- Pinterest video pins (S): https://bundle.social/blog/pinterest-pin-api, https://postproxy.dev/blog/pinterest-api-posting-integration-guide/
- Facebook ad breaks on Page videos (S): https://developers.facebook.com/docs/graph-api/reference/page/videos/
