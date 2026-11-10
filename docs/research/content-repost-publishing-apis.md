# content-repost: publishing short video through official APIs (2026-11-10)

> **What this is.** Research for the `content-repost` plan (`REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`),
> gathered on 2026-11-10 by a read-only researcher (Opus 5.5) from the platforms' own pages, then read by
> the main session. Each fact is marked **V** (read on the primary page that day), **S** (third-party
> only) or **U** (from memory or inferred). Limits and API versions change: re-read the page before
> building on a line.
>
> **Checked a second time by the main session, on the primary page:**
> - **YouTube:** `videos.insert` and `search.list` have their own quota buckets, 100 calls a day each by
>   default, 1 unit a call. The upload cost fell from about 1,600 to about 100 units on 2025-12-04.
>   Uploads from unverified projects are no longer locked to private since 2026-11-02
>   ([quota costs](https://developers.google.com/youtube/v3/determine_quota_cost),
>   [revision history](https://developers.google.com/youtube/v3/revision_history)).
> - **TikTok:** the Direct Post page must let the user choose the privacy status with no default and
>   consent to each upload. An unaudited client reaches 5 users a day, on private accounts, with
>   `SELF_ONLY` posts ([content sharing guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines),
>   updated 2026-08-04).
> - **Facebook Page Reels:** 3 to 90 seconds; `video_state` DRAFT, SCHEDULED or PUBLISHED; scheduling
>   from 10 minutes to 29 days ahead; 30 API posts a day; a hosted `file_url` is accepted
>   ([Reels publishing](https://developers.facebook.com/docs/video-api/guides/reels-publishing)).
> - **Instagram:** 100 API posts in 24 hours on the publishing page (its carousel section says 50), no
>   scheduling parameter, a public `video_url` or a resumable upload
>   ([content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing)).
>
> Everything else stands as the researcher reported it.

How sources are marked: **V** means I read it today on the primary page; the page's own date is given where it shows one. **S** means I only found it in a third-party source. **U** means it comes from memory or is inferred and has not been checked.

## 1. Summary matrix

| Platform | Publish API and scope | Pulls from a URL, or bytes must be pushed | Public posting before review? | Post cap | Native scheduling via API | AI-disclosure flag in API |
|---|---|---|---|---|---|---|
| TikTok | Content Posting API. `video.publish` for Direct Post, `video.upload` for the inbox/draft flow (V) | Both. `PULL_FROM_URL` needs a verified domain or URL prefix (V) | No. An unaudited client reaches at most 5 users per 24h, posts are `SELF_ONLY`, and the accounts must be private (V) | About 15/day per creator, shared across all Direct Post apps. 6 init requests/min per token (V) | No (V: no field) | `is_aigc` (V) |
| Instagram Reels | IG Graph API. `instagram_business_content_publish` with Instagram Login, or `instagram_content_publish` with Facebook Login (V) | Pull through `video_url`, or resumable upload (bytes or a `file_url` header) with Facebook Login (V) | Only for accounts that hold roles on the app (Standard Access). Advanced Access needs App Review and Business Verification (V) | Publish page says 100 posts/24h, but its carousel section says 50 (the page contradicts itself, V). 400 containers/24h (V) | No (V) | `is_ai_generated`, added 2026-06-22 (V) |
| Facebook Page Reels | `/{page-id}/video_reels`. `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` (V) | `file_url` header on rupload, or bytes (V) | App Review required (U on details) | 30 API posts/24h per Page (V) | **Yes**. `video_state=SCHEDULED` plus `scheduled_publish_time`, from 10 min to 29 days ahead. `DRAFT` is also available (V) | `is_ai_generated` (V) |
| Facebook Page video | `graph-video.facebook.com/{page}/videos` with the same permissions (V) | Bytes through the Resumable Upload API, per the page I read (V). `file_url` is not documented on that page (U) | Same as Reels | Not found | Not on the page I read (U: a `scheduled_publish_time` parameter has existed historically) | Not on that page |
| Threads | `/{user}/threads` then `/threads_publish`. `threads_basic` and `threads_content_publish` (V) | Pull only: public `video_url` (V) | Threads testers only, until advanced access (V) | 250 posts/24h (V) | No (V) | `is_made_with_ai` (V) |
| YouTube | Data API v3 `videos.insert`. `youtube.upload` (V) | **Push bytes only** (resumable) (V for the upload; no URL-pull parameter exists) | **Yes, since 2026-11-02**: the private-only lock on unverified projects was removed (V) | `videos.insert` has its own bucket: **100 calls/day per project by default**, 1 unit each (V) | **Yes**. `status.publishAt` with `privacyStatus=private` (V) | `status.containsSyntheticMedia` (V) |
| Snapchat | Public Profile API on `businessapi.snapchat.com`. Scope `snapchat-profile-api` (V) | **Push only**: AES-256-CBC-encrypted bytes, 32 MB chunks (V) | **Allowlist only**, arranged through a Snap contact (V) | Not found | Not documented (V) | Not found |
| Reddit | Data API `/api/submit` (U) | U | Approval required for new API access since 2025-11-11 under the "Responsible Builder Policy" (S) | U | No (U) | Not found |

---

## 2. TikTok

**A. Access**
- Docs:
  - https://developers.tiktok.com/doc/content-posting-api-get-started
  - https://developers.tiktok.com/doc/content-posting-api-reference-direct-post (last updated 2026-10-27)
  - https://developers.tiktok.com/doc/content-sharing-guidelines (last updated 2026-08-04)
- Scopes:
  - `video.publish` for Direct Post and for the creator-info query.
  - `video.upload` for the inbox (draft) flow (V).
  - `video.list` for metrics (V).
- Unaudited Direct Post (V, content-sharing-guidelines):
  - At most 5 users may post in a 24h window.
  - All posting accounts must be private at posting time.
  - Posts are `SELF_ONLY`.
  - Init returns 403 `unaudited_client_can_only_post_to_private_accounts`.
  - "All content posted by unaudited clients will be restricted to private viewing mode" (direct-post reference).
- App review (V, https://developers.tiktok.com/doc/app-review-guidelines, 2026-08-04):
  - A demo video of the full end-to-end flow is required, on the domain the app is submitted under.
  - "Apps for private or personal use are not permitted"; apps still in development or testing are not approved.
  - No review duration is published (not found).
- Caps (V): audited and unaudited clients both have a 24h creator cap based on the audit application's usage estimates. TikTok also states a posting cap of "typically around 15 posts per day per creator account, shared across Direct Post clients."

**B. Upload** (V, https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide)
- Video specs:
  - Containers: MP4 (recommended), WebM, MOV.
  - Codecs: H.264 (recommended), H.265, VP8, VP9.
  - Frame rate: 23–60 fps.
  - Resolution: 360–4096 px on each side.
  - Size: up to 4 GB.
  - Duration: 3 min for all creators; some accounts get 5 or 10 min; "up to 10 minutes" through the init endpoint. Each creator's real limit is `max_video_post_duration_sec` from `/v2/post/publish/creator_info/query/` (20 req/min, V).
- File upload: chunks of 5–64 MB (the final chunk may be up to 128 MB), 1–1000 chunks, sent in order. `upload_url` is valid for 1h (direct-post reference).
- `PULL_FROM_URL`:
  - HTTPS only, no redirects (a 3xx makes the URL invalid).
  - Ownership must be verified, either for the domain (DNS TXT, which covers all subdomains) or for a URL prefix (host must be a domain, not an IP).
  - The download times out 1h after it starts; ingress is up to 100 Mbps.
  - Unverified URLs fail with `url_ownership_unverified`.
- Status (V, https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status, 2026-08-04):
  - Poll `/v2/post/publish/status/fetch/` (30 req/min).
  - States: `PROCESSING_UPLOAD`, `PROCESSING_DOWNLOAD`, `SEND_TO_USER_INBOX`, `PUBLISH_COMPLETE`, `FAILED`.
  - **Webhooks exist**: `post.publish.complete`, `.failed`, `.inbox_delivered`, `.publicly_available`, `.no_longer_publicaly_available`.
  - Moderation "can take a few hours"; `publicaly_available_post_id` is filled in only after moderation.

**C. Post fields** (V, direct-post reference)
- `title` (the caption): 2200 UTF-16 runes. Hashtags go inside it; no separate tag field.
- `privacy_level`: must be one of the values creator_info returns.
- `disable_comment`, `disable_duet`, `disable_stitch`.
- `video_cover_timestamp_ms`: a frame of the video only; no custom image upload.
- `brand_content_toggle` (paid partnership) and `brand_organic_toggle` (own business). The flattened table looked like it marks `brand_content_toggle` as required; check the live spec.
- `is_aigc`: produces the label "Creator labeled as AI-generated."
- Not available: scheduling, location, collaborators, playlists, first comment, sounds/music library.
- Inbox flow (`/v2/post/publish/inbox/video/init/`, V): the body carries `source_info` only, with no caption or privacy fields. The user finishes the post in the TikTok app from an inbox notification. Limit: 5 pending shares per 24h (403 `spam_risk_too_many_pending_share`).
- Buffer says the API gives no access to TikTok's music library (S).

**D. Quotas** (V):
- 6 init requests/min per token.
- 30 status requests/min per token.
- About 15 posts/day per creator.
- Errors include `spam_risk_too_many_posts` and `reached_active_user_cap`.

**E. Metrics**
- `/v2/video/query/` (`video.list`) returns `view_count`, `like_count`, `comment_count`, `share_count`, `duration` and `is_aigc` only, up to 20 IDs per call (V, https://developers.tiktok.com/doc/tiktok-api-v2-video-query, 2026-08-24).
- Not in that API: watch time, retention, reach, saves.
- Audience activity by hour: not in the Display API. It is reportedly in the TikTok API for Business (`audience_activity` / `audience_activity_hour`) (S: https://docs.adverity.com/reference/connectors/connector-tiktok-business.html). Not verified on TikTok's site.

**F. Policy**
1. Automation (V, content-sharing-guidelines):
   - The page must "fetch the latest creator info when rendering the post page" and show the creator's nickname.
   - "Users must manually select the privacy status from a dropdown and there should be no default value."
   - Interaction toggles: "none should be checked by default."
   - The commercial-disclosure toggle is off by default; once on, "Your brand" or "Branded content" must be chosen; branded content cannot be private.
   - A Music Usage Confirmation declaration must appear before the publish button.
   - A preview is expected, and content may be sent only after the user "has expressly consent[ed] to the upload."
   - Users must be able to edit preset titles and hashtags.
   - No promotional watermarks.
   - The page never mentions background or rule-based posting. In practice it describes posting per post, with the user acting each time, and has no rule for automation. A post triggered by a stored rule cannot meet "no default privacy" or per-upload express consent (inference, U).
   - The **inbox flow** avoids the Direct Post UX, but only because the user finishes each post in the app, and it is capped at 5 pending shares per 24h. It is not unattended.
2. ML training / aggregation: the developer terms (last modified 2025-12-26, https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en) have no ML clause. §III.3(h) forbids "build, help build, or supplement any profiles, databases, or similar records on any individual, device, content, or browser" (V). The developer guidelines (2026-08-04) have no ML clause either (V).
3. Retention (V): no fixed period. Use is limited to "solely for the purpose of developing, maintaining, and supporting your Applications"; §VI requires deletion on termination.
4. AI labelling (V, https://www.tiktok.com/community-guidelines/en/integrity-authenticity, released 2026-08-25, effective 2026-09-24): creators must "label AI-generated or significantly edited content that shows realistic-looking scenes or people."
5. Originality (V, same page):
   - "Content is also ineligible for the FYF if it includes unoriginal or reused material without anything new."
   - "You should only post content you created or have the right to share."
   - Nothing is said specifically about clips cut from the creator's own video.
   - Developer guidelines: "Never remove a creator's copyright mechanisms (such as watermarks) without consent."

---

## 3. Instagram Reels

**A. Access** (V, https://developers.facebook.com/docs/instagram-platform/overview, https://developers.facebook.com/docs/instagram-platform/content-publishing)
- Requires an IG professional account (business or creator). Instagram Login needs no Facebook Page; Facebook Login needs a linked Page.
- Publish permissions:
  - Instagram Login (`graph.instagram.com`): `instagram_business_basic` and `instagram_business_content_publish`.
  - Facebook Login (`graph.facebook.com`): `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`, plus `ads_management` and `ads_read` if the user has a Business Manager role on the Page.
- Insights permissions: `instagram_business_manage_insights` or `instagram_manage_insights`.
- Serving accounts the developer does not own requires Advanced Access, which requires App Review and Business Verification. Review duration: not found.
- Tokens: long-lived tokens last 60 days and can be refreshed.

**B. Upload** (V, https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media; the page says the latest version is v27.0)
- Containers: `video_url`, which must be public at publish time because Meta fetches it with cURL. Or `upload_type=resumable` to `rupload.facebook.com/ig-api-upload/{id}`, sending bytes or a `file_url` header; the resumable path is "available only for apps that have implemented Facebook Login for Business" (V, resumable-uploads page).
- Video specs:
  - MOV or MP4, moov atom at the front, no edit lists.
  - H.264 or HEVC, progressive scan, closed GOP, 4:2:0.
  - 23–60 fps, width up to 1920 px.
  - Aspect ratio 0.01:1 to 10:1 (9:16 recommended).
  - Up to 25 Mbps VBR.
  - Audio: AAC, 48 kHz maximum, 128 kbps.
  - Duration **3 s to 15 min**; size up to **300 MB**.
- Status: `GET {container}?fields=status_code` returns EXPIRED, ERROR, FINISHED, IN_PROGRESS or PUBLISHED. Containers expire after 24h. Meta recommends polling once a minute for at most 5 minutes.

**C. Post fields** (V, same reference)
- `caption`: 2200 characters, 30 hashtags, 20 @mentions.
- `collaborators`: up to 3 usernames.
- Cover: `cover_url` (JPEG, up to 8 MB) or `thumb_offset`.
- `share_to_feed`, `location_id`, `user_tags`, `audio_name`.
- `trial_params.graduation_strategy` (MANUAL or SS_PERFORMANCE) for trial Reels.
- `is_ai_generated`.
- `branded_content_sponsor_ids` (up to 2), which auto-sets `is_paid_partnership`.
- `poll_attachment`, `is_comment_prompt_used`.
- `alt_text`: **not supported for Reels**.
- Scheduling: **none**. Meta tells apps that let users schedule posts to enforce the rate limit themselves.
- First comment, comment toggles and music library: not in the container parameters. Metricool says Reels with audio outside its library, or with interactive stickers, must be published manually (S).

**D. Quotas**
- Posts: 100 per 24h on `/media_publish`, but the carousel section of the same page says 50 (contradiction, V). Usage is readable at `GET /{ig}/content_publishing_limit`.
- Containers: 400 per 24h.
- API calls: 4800 × impressions per 24h (V).

**E. Metrics** (V, https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights)
- Reels: `views`, `reach`, `likes`, `comments`, `shares`, `saved`, `reposts`, `total_interactions`, `ig_reels_avg_watch_time`, `ig_reels_video_view_total_time`, `reels_skip_rate`, `crossposted_views`, `facebook_views`.
- Data may lag up to 48h; data is stored for up to 2 years.
- Deprecated 2025-01-21 (v22+, all versions by 2025-04-21): `plays`, `impressions`, `clips_replays_count`, `ig_reels_aggregated_all_plays_count` (V, changelog).
- `online_followers`: not in the user-insights metrics table. The only mention is a limitations note that its data covers "only … the last 30 days" and is unavailable under 100 followers (V, https://developers.facebook.com/docs/instagram-platform/api-reference/instagram-user/insights). Whether it still works: unclear (U).

**F. Policy**
- Meta Platform Terms (last updated 2026-02-03, https://developers.facebook.com/terms/; V):
  - No express ML clause. §3.a.viii forbids processing "for purposes other than the applicable permitted purposes set forth in Meta's Developer Docs."
  - §3.a.v forbids building or augmenting user profiles without consent.
  - §5.b.ii.2 requires keeping each client's data separate.
  - The glossary says anonymized or aggregated data is still Platform Data.
  - Retention: delete "when retaining the Platform Data is no longer necessary for a legitimate business purpose." No fixed number of days.
- Developer Policies (2026-02-03, https://developers.facebook.com/devpolicy/; V), §1.7: "Obtain consent from people before publishing content or taking any other action on their behalf." There is no per-post review requirement, so one standing consent is not excluded on the text (U interpretation).
- Unoriginal content: see Facebook below. For Instagram specifically, I did not fetch a primary policy page (not verified).

---

## 4. Facebook Pages

**A/B. Reels** (V, https://developers.facebook.com/docs/video-api/guides/reels-publishing, examples use v27.0)
- Flow: `start`, then upload to `rupload.facebook.com/video-upload/{id}` (bytes, or a `file_url` header), then `finish`.
  - `file_url` is rejected for robots.txt-restricted hosts and for fbcdn URLs.
- Specs:
  - **3–90 s** (60 s if published as a Page story).
  - 9:16, 1080×1920 recommended, 540×960 minimum.
  - 24–60 fps, fixed rate, progressive scan.
  - H.264, H.265, VP9 or AV1, 4:2:0, closed GOP of 2–5 s.
  - Audio: AAC-LC, 48 kHz, stereo, at least 128 kbps.
- Status: `GET {video-id}?fields=status`, with upload, processing and publishing phases. There is a copyright check at upload (`copyright_check_information`).

**C. Fields**
- `description` (hashtags allowed), `title`, `place`.
- `video_state`: DRAFT, SCHEDULED or PUBLISHED.
- `scheduled_publish_time`: more than 10 min and at most 29 days ahead.
- `is_ai_generated`.
- Collaborators: through `POST /{video-id}/collaborators`, Pages only, 10 invitations per Page per 24h.
- Audience is public only.

**Regular video** (V, https://developers.facebook.com/docs/video-api/guides/publishing): the Resumable Upload API returns a handle, then `POST graph-video.facebook.com/v27.0/{page}/videos` with `title` and `description`. The page lists no size or duration limits and no scheduling or thumbnail fields (not found).

**D.** Reels: 30 API-published posts per 24h per Page (V).

**E. Metrics** (V, https://developers.facebook.com/docs/graph-api/reference/video/video_insights/)
- Reels: `blue_reels_play_count`, `fb_reels_total_plays`, `fb_reels_replay_count`, `post_video_avg_time_watched`, `post_video_view_time`, `post_video_retention_graph`, `post_impressions_unique`, `post_video_followers`, `post_video_social_actions`, `post_video_likes_by_reaction_type`.
- Permissions listed: `read_insights` and `pages_manage_engagement`, with a token from someone who can perform ANALYZE tasks.
- Page insights (V, https://developers.facebook.com/docs/graph-api/reference/page/insights/):
  - "By June 15, 2026, a number of the Page Insights metrics will be deprecated for all API versions."
  - `*_impressions_unique` and `post_impressions*` are marked "Deprecated above Graph API v25."
  - `page_fans_online` is not on the page (not found).

**F. Unoriginal content** (V, https://creators.facebook.com/blog/combating-unoriginal-content, 2025-07-14; I read the Arabic version):
- Accounts that repeatedly reuse others' content lose monetization for a period, and all their posts get reduced distribution.
- "Simply compiling clips or adding your own watermark does not count as a meaningful enhancement."
- **"You can share the same content across any of your Pages or profiles."**
- "If our systems detect duplicate videos on Facebook, we will reduce distribution of the copies."
- Clips cut from the creator's own long video are the creator's own content, but a clip identical to an already-posted video may count as a duplicate (inference, U).

---

## 5. Threads

All V; docs: https://developers.facebook.com/docs/threads/posts, https://developers.facebook.com/docs/threads/reference/publishing, https://developers.facebook.com/docs/threads/overview, https://developers.facebook.com/docs/threads/insights.

- **Flow:** create a container (`media_type=VIDEO`, public `video_url`), wait about 30 s on average, then `threads_publish`. Pull only.
- **Access:** without advanced access to `threads_content_publish`, posting works only for the app's Threads testers.
- **Video specs:**
  - MOV or MP4, H.264 or HEVC, 23–60 fps, width up to 1920 px.
  - Up to 100 Mbps.
  - Up to **300 s**, up to **1 GB**.
- **Post fields:**
  - Text: 500 characters, with emoji counted by UTF-8 bytes.
  - `reply_control`: everyone, accounts_you_follow, mentioned_only, parent_post_author_only, followers_only.
  - `alt_text`: up to 1000 characters, for images and video.
  - `topic_tag`: 1–50 characters, no "." or "&".
  - `location_id`, `allowlisted_country_codes`, `is_spoiler_media`, `enable_reply_approvals`.
  - `crossreshare_to_ig` (shares to Instagram as a Story).
  - `is_made_with_ai`; Meta may still apply its AI label automatically.
  - `link_attachment` works on text-only posts. Up to 5 links per post, enforced from 2025-12-22.
  - No scheduling.
- **Limits:** 250 posts, 1000 replies and 100 deletions per 24h. Usage is readable at `GET /threads_publishing_limit`.
- **Metrics** (`threads_manage_insights`):
  - Per post: views, likes, replies, reposts, quotes, shares.
  - Per user: `views` time series, `followers_count`, `follower_demographics` (100+ followers).
  - Data is available only from 2024-04-13. No by-hour audience metric.

---

## 6. YouTube (Shorts and regular uploads)

**A. Access** (V, https://developers.google.com/youtube/v3/docs/videos/insert)
- Scopes: `youtube.upload` (or `youtube`, `youtube.force-ssl`, `youtubepartner`).
- Formats: `video/*`, up to 256 GB.
- **2026-11-02 revision** (V, https://developers.google.com/youtube/v3/revision_history): "Videos uploaded through the videos.insert method from unverified API projects are no longer restricted". This reverses the 2020-07-28 private-only lock. An unset `privacyStatus` now defaults to public, though some creator settings can force private. The insert page itself reads "are not restricted to private viewing mode."
- A compliance audit is still the route to a quota extension (Developer Policies §III.D.3, V).
- Google OAuth app verification for the sensitive or restricted `youtube.upload` scope is a separate Google Cloud process that I did not check (U).

**B. Upload**
- Push bytes only; resumable uploads (`uploadType=resumable`). No pull from a URL.
- Shorts (V, https://support.google.com/youtube/answer/15424877): **up to 3 min**, square or vertical, for uploads from 2024-10-15 (Official Artist Channels from 2025-12-08). A 16:9 video counts as long-form.
- There is no "Short" flag in the API; classification follows aspect ratio and length (inferred from the docs, U).
- Custom Shorts thumbnails through `thumbnails.set` after processing: **new on 2026-11-03** (`shortsAspectRatio`) (V, revision history).
- Thumbnail upload limit raised from 2 MB to 50 MB on 2026-09-14 (V).

**C. Fields** (V, https://developers.google.com/youtube/v3/docs/videos)
- `snippet.title`: 100 characters, no "<" or ">".
- `snippet.description`: 5000 bytes.
- `snippet.tags`: 500 characters in total; a tag containing a space counts its quotes.
- `categoryId`, `defaultLanguage`, `defaultAudioLanguage`.
- `privacyStatus`: public, private or unlisted.
- **`publishAt`**: native scheduling. Only works while the video is private and has never been published.
- `selfDeclaredMadeForKids`.
- **`containsSyntheticMedia`**: altered or synthetic content disclosure.
- `embeddable`, `license`, `publicStatsViewable`, `recordingDate`.
- `paidProductPlacementDetails.hasPaidProductPlacement`.
- **`brandPartner`** part (channelId or channelHandle): new on 2026-07-07 (V).
- Playlists via `playlistItems.insert` (50 units). Captions via `captions.insert` (400 units).
- Comment disabling: not found among the insert fields (U).

**D. Quota** (V, https://developers.google.com/youtube/v3/determine_quota_cost; revision history)
- Since 2026-06-01, quota is split into separate buckets.
- "The search.list and videos.insert methods have their own quota buckets. Each of these methods has a default daily limit of 100 per day." The table row for `videos.insert` reads "100 quota per day. Each call costs 1 quota."
- **This limit is per Cloud project, not per channel** (inferred from "Projects that enable…"). One shared project therefore uploads at most about 100 videos a day across all customers unless the quota is extended.
- History: 2025-12-04 the documented upload cost dropped from about 1600 to about 100 units; 2026-06-03 `videos.batchGetStats` arrived with its own 10,000/day bucket.
- Everything else shares 10,000 units/day.

**E. Metrics and discovery**
- `videos.list` statistics: `viewCount`, `likeCount`, `commentCount`. From 2026-08-24/27, views count from the first frame of playback, including autoplay (V).
- Analytics API (V, https://developers.google.com/youtube/analytics/metrics, https://developers.google.com/youtube/analytics/channel_reports):
  - Metrics: `averageViewDuration`, `averageViewPercentage`, `estimatedMinutesWatched`, `engagedViews`.
  - **Retention report**: dimension `elapsedVideoTimeRatio` (required); metrics `audienceWatchRatio`, `relativeRetentionPerformance`, `startedWatching`, `stoppedWatching`, `totalSegmentImpressions`.
  - The report requires a filter `video==<one ID>` (no lists). Optional filters: `audienceType`, `subscribedStatus`, `youtubeProduct`.
  - Scope `yt-analytics.readonly`; the user must own the channel. No audit is stated for this read.
  - `audienceWatchRatio` above 1 marks rewatched segments, which is the closest official equivalent to "most replayed."
- Data freshness: not stated (not found).
- "When viewers are on YouTube" by hour: not found in the Analytics docs I read (U: I believe there is no such API dimension).
- RSS feed: `https://www.youtube.com/feeds/videos.xml?channel_id=UC_x5XG1OV2P6uZZ5FSM9Ttw` returned a live feed today with 15 entries, latest 2026-10-29. The feed carries **no `rel="hub"` link** (V).
- WebSub: https://developers.google.com/youtube/v3/guides/push_notifications is still published. Hub `https://pubsubhubbub.appspot.com`, topic `https://www.youtube.com/xml/feeds/videos.xml?channel_id=…`. It notifies uploads and title or description changes "in near real-time." No deprecation notice, and no lease or latency figure on the page (V). Lease maximum: not verified (U: commonly cited as about 10 days).

**F. Policy** (V, https://developers.google.com/youtube/terms/developer-policies; no date shown)
1. Automation, §I.2: "you must not automate or trigger views, uploads, comments, likes… or other actions" "without the user's prior specific and express consent." §III.E.3.d: "the user must expressly consent to those actions prior to their actual execution." Whether one standing rule counts as "specific" consent is open to interpretation (U).
2. Aggregation, §III.E.2.a: "Do not aggregate API Data except that you may only aggregate API Data relating to YouTube channels." No ML clause in the Developer Policies or the API ToS (V).
3. Retention, §III.E.4: stored data must be deleted or refreshed after 30 days. For analytics, the client must check every 30 days that it is still authorized. Since 2026-05-04 and 2026-06-01, audited analytics developers may keep "some statistical data for a duration beyond 30 days" (V, https://developers.google.com/youtube/terms/revision-history).
4. AI labelling (V, https://support.google.com/youtube/answer/14328491):
   - Must disclose realistic altered or synthetic content.
   - Exempt: captions including auto-captions, color and lighting changes, sharpening and upscaling, cloning your own voice for dubs, AI help with titles and thumbnails.
   - Cutting and captioning does not need disclosure on this text.
   - The help page does not mention the API field; the field description is on the videos resource page.
5. Inauthentic content (V, https://support.google.com/youtube/answer/1311392):
   - On 2025-07-15 "repetitious" was renamed "inauthentic" and now names "repetitive or mass-produced" content.
   - The reused-content policy is unchanged. Not allowed: "Clips … edited together with little or no narrative."
   - The page says nothing about reusing your own content.
   - This is a YouTube Partner Program monetization policy, not an upload ban.

---

## 7. Snapchat

All V unless marked; docs: https://developers.snap.com/api/marketing-api/Public-Profile-API/GetStarted, …/ProfileAssetManagement, …/Metrics, …/FAQ.

- **Access:**
  - "The Public Profile API is currently allowlist only." Send the client ID to "your Snap contact."
  - Prerequisites: a Snapchat account and a Snap Business (Organization) account.
  - Scope `snapchat-profile-api`; the FAQ says `snapchat-marketing-api` may also matter.
  - Access tokens last 3600 s.
  - The page gives two token URLs (`/access_token` and `/token`) without reconciling them.
- **Upload:**
  - Encrypt the file with AES-256-CBC (32-byte key, 16-byte IV) and send key and IV in base64 to `POST media`.
  - Upload chunks of up to 32 MB with `ADD` (part numbers 1–35), then `FINALIZE`. Up to 1 GB.
  - A media object expires 24h after creation.
- **Specs:**
  - MP4, **5–300 s** for both Spotlight and Story. The older 5–60 s figure is not on the current page.
  - Any aspect ratio, except posts with a `link` or `captions`, which must be 9:16 (16:9 also accepted).
- **Spotlight post fields:**
  - `locale` (required).
  - `description`: up to 160 characters, hashtags allowed.
  - `link`, `link_sticker_placement`, `link_sticker_text`, `captions`.
  - `skip_save_to_profile`: no longer supported and ignored.
- **Story post fields:** `customized_ttl` (1 day to 1 week).
- **Saved Stories:** title up to 45 characters, 5 min total.
- **Status:** a Spotlight goes SUBMITTED, then LIVE or REJECTED, read by fetching the Spotlight by ID. No webhook.
- **Not documented:** scheduling (the page mentions "scheduled posts" but gives no parameter), rate limits, daily caps.
- **Metrics:**
  - VIEWS, VIEWERS, VIEW_TIME_MILLIS, AVG_VIEW_TIME_MILLIS, SHARES, FAVORITES, COMPLETES (stories), per container.
  - Last 90 days, finest granularity DAY. No hourly data.
  - The FAQ says the UI and the API "usually … synchronize after 24 hours."
- **Not found:** an AI flag, and policy text on automation or ML.

---

## 8. Reddit (brief)

- Every Reddit-owned page I tried was blocked: reddit.com/dev/api, developers.reddit.com, redditinc.com and support.reddithelp.com (403 or fetch refused).
- Responsible Builder Policy, 2025-11-11 (S, redditdev mirrors and blogs):
  - Self-service API access is closed; new OAuth access needs manual approval.
  - Reddit aims for about a 7-day turnaround; denials were reported.
  - Devvit is the preferred route; existing bots are unaffected.
- Data API terms (S): ML or AI training without permission is not allowed; commercial use needs a separate agreement with Reddit.
- Video posting through `/api/submit` (kind `video`) depends on a media-upload endpoint that I believe is undocumented (U).
- Conclusion: a commercial multi-tenant publisher would need a commercial agreement and approval (S/U).

---

## 9. Cross-cutting answers

**Pulls from a public HTTPS URL** (V):
- TikTok, but only for a verified domain or URL prefix, HTTPS, no redirects, 1h download window.
- Instagram `video_url`, or the `file_url` header on resumable upload (Facebook Login only).
- Facebook Reels `file_url` header (robots.txt and fbcdn URLs rejected).
- Threads `video_url`.
- For Meta, the URL must be reachable when Meta fetches it; for Instagram that is publish time, and the container expires after 24h.

**Need the bytes pushed** (V):
- YouTube.
- Snapchat (encrypted).
- Facebook regular video, per the page I read.

**Established schedulers** (all S):
- Buffer (https://support.buffer.com/articles/using-tiktok-with-buffer-oGEroY9Of2):
  - TikTok can be set to "Automatic" ("we'll automatically publish it for you") or "Notify Me."
  - Music, polls and over-length videos fall back to notification.
  - 25 posts per 24h, 3 s to 10 min, up to 1 GB, 2200 characters, up to 5 hashtags.
  - The article does not say what per-post choices the user makes.
- Later (https://help.later.com/hc/en-us/articles/360042772934-Enable-Auto-Publishing):
  - TikTok auto publish is set up on the web, 3 s to 3 min. Its pages contradict each other on whether a Business account is needed.
  - An Instagram business or creator profile is required.
- Metricool (https://help.metricool.com/how-to-manually-publish-via-notification-5ds3m):
  - Most TikTok posts and Reels auto-publish.
  - Exceptions: music outside the top 100 or outside its library, and interactive stickers.
- Hootsuite: the only TikTok item found is "mobile push notification publishing" (https://www.hootsuite.com/whats-new/tiktok-support-in-mobile-push-notification-publishing, 2026-07-22, title only).
- These schedulers passed TikTok's audit while still having a composer the user opens for each post; a fully rule-triggered TikTok post is not evidenced by any of them.

**2025–2026 platform changes** (all V):
- YouTube:
  - 2025-12-04: upload cost about 1600 → about 100 units.
  - 2026-06-01: separate quota buckets, with `videos.insert` capped at 100/day.
  - 2026-07-07: `brandPartner` part.
  - 2026-08-27: view counting aligned across formats.
  - 2026-11-02: private-only lock on unverified projects removed.
  - 2026-11-03: custom Shorts thumbnails.
  - 2025-07-15: inauthentic-content rename.
- Instagram:
  - 2025-01-21: `views` metric added; `plays` and `impressions` deprecated.
  - 2025-03-24: `alt_text` (images only).
  - 2025-12-03: trial Reels and new metrics.
  - 2026-04-22: Partnership Ads label parameters.
  - 2026-06-22: `is_ai_generated`.
  - 2026-07-30: `media_url` omitted for videos with copyrighted audio.
- Graph API versions: v22.0 sunsets 2027-05-20, v23.0 sunsets 2027-10-08, v24.0 sunsets 2028-02-18, v25.0 sunsets 2028-07-29 (https://developers.facebook.com/docs/graph-api/changelog). Page Insights: some metrics deprecated by 2026-06-15.
- Threads: 5-link cap from 2025-12-22.
- TikTok: community guidelines updated (effective 2026-09-24). No Content Posting API change appears in the changelog for 2025–2026 (https://developers.tiktok.com/doc/changelog).
- Snapchat: duration now 5–300 s; `skip_save_to_profile` ignored.

---

## Surprises

- **YouTube removed the private-only lock for unverified projects on 2026-11-02.** Most guides still say an audit is required before public uploads.
- **YouTube's `videos.insert` is capped at 100 calls/day per project by default** since 2026-06-01. For a multi-tenant control plane on one Cloud project, this is the binding limit, not the 10,000 units.
- The Meta Graph API changelog lists v26.0 (2026-07-29) as the newest version, yet the reference pages say "latest API version is: v27.0." The two pages disagree.
- Instagram's own publishing page states both 100 and 50 posts per 24h.
- Facebook Page Reels through the API are still **3–90 s**, while Instagram Reels through the API allow up to 15 min.
- Facebook Page Reels are the only Meta surface with native API scheduling (`SCHEDULED`, 10 min to 29 days ahead). Instagram and Threads have none.
- TikTok's inbox/draft flow has **no caption or privacy fields** and is capped at 5 pending shares per 24h. It does not scale as a workaround.
- TikTok has webhooks for publish status, so polling is not the only option.
- TikTok pull-from-URL requires DNS or prefix verification of a domain. A bare-IP customer server cannot be the pull source.
- Snapchat lengthened its limit to 5–300 s, but access is still allowlist-only through a Snap contact.
- Snapchat requires client-side AES encryption of every upload.
- YouTube Developer Policies forbid aggregating API data except data "relating to YouTube channels." The 30-day rule now has an exception for audited analytics developers (2026-06-01).
- Meta's July 2025 unoriginal-content post explicitly allows sharing the same content across your own Pages or profiles, but duplicate copies get reduced distribution.

## Could not verify

- Reddit: every official page was blocked (reddit.com, developers.reddit.com, redditinc.com, reddithelp). All Reddit facts above are secondary or from memory.
- TikTok audit duration, and TikTok Business API `audience_activity` on TikTok's own docs (only Adverity's connector docs).
- Instagram `online_followers` current status: no deprecation entry found, but it is absent from the metrics table.
- Facebook `page_fans_online`: not on the Page Insights page.
- Facebook regular-video limits, `file_url` and scheduling fields: not on the guide I read.
- Instagram's original-content or reposted-content policy page: not fetched.
- YouTube WebSub lease length and delivery latency; YouTube Analytics data freshness; whether any hourly "viewers online" dimension exists.
- Google OAuth verification requirements and timelines for the `youtube.upload` and `yt-analytics.readonly` scopes.
- Meta App Review and Business Verification timelines.
- Whether TikTok's `brand_content_toggle` is required: the flattened table was ambiguous.
- Hootsuite's help-centre content on TikTok and Instagram auto-publishing: only the title of the announcement was found.
- Snapchat rate limits, daily post caps, scheduling parameters, and any AI or automation policy: none found on the pages fetched.
