# Publishing to Snapchat, X, Pinterest and Medium: what each platform's own pages say

Read on 2026-11-18, before anything was built, at the owner's word («خش على سناب شات و منصة X و Pintrest و Medium»).
Every claim names the page it came from; a claim a vendor's page made and the platform's own did not is marked
**unconfirmed**. What is built from this lives in `lib/<platform>/` and `lib/publishing/channels/` (ADR-118's seam).

## Snapchat: the Public Profile API (allowlisted)

- **Access is by allowlist only.** "The Public Profile API is currently allowlist only": a business account and an OAuth
  app created from Ads Manager's Business Details (not the Developer Portal, whose client ids do not work here), then the
  client id, never the secret, sent to a Snap contact with the intended use.
  ([Getting started](https://developers.snap.com/api/marketing-api/Public-Profile-API/GetStarted))
- **Sign-in:** `https://accounts.snapchat.com/login/oauth2/authorize` with `response_type=code`, `scope=snapchat-profile-api`
  and a `state`; the token at `https://accounts.snapchat.com/login/oauth2/access_token` with the client secret (no PKCE
  named); the access token lasts 3600 s; a refresh answer carries a new refresh token. (Same page; the page also names
  `…/oauth2/token` once, so the token path is checked against the first live sign-in.)
- **The signed-in person's profile:** `GET https://businessapi.snapchat.com/v1/public_profiles/my_profile` (needs
  `snapchat-profile-api`): `id`, `display_name`, `snap_user_name`, `profile_tier`.
  ([Profiles](https://developers.snap.com/api/marketing-api/Public-Profile-API/Profiles))
- **Upload:** the file encrypted whole with AES-256-CBC, no salt, a 32-byte key and a 16-byte IV;
  `POST /v1/public_profiles/{profile_id}/media` with `type` `VIDEO`, `name`, `key` and `iv` (both base64) answers
  `media_id`, `add_path` and `finalize_path`; each part (up to 32 MB, `part_number` 1 to 35) is a multipart `POST` to
  `https://businessapi.snapchat.com{add_path}` with `action=ADD`, `file` and `part_number`; then
  `action=FINALIZE` to `finalize_path`. A media object must be used within 24 hours.
  ([Profile asset management](https://developers.snap.com/api/marketing-api/Public-Profile-API/ProfileAssetManagement))
- **Spotlight:** `POST /v1/public_profiles/{profile_id}/spotlights` with `media_id`, `locale` (required, `en_US`),
  `description` (up to 160 characters, hashtags allowed), `link` (optional); `skip_save_to_profile` is ignored now. The
  answer carries `spotlight_id`; its `status` is `SUBMITTED`, `LIVE` or `REJECTED`, read with
  `GET /v1/public_profiles/{profile_id}/spotlights/{spotlight_id}`. MP4, 5 to 300 s, any shape. (Same page)
- **Story:** `POST /v1/public_profiles/{profile_id}/stories` with `media_id` and an optional `customized_ttl`. (Same page)
- **Errors:** `request_status` `ERROR` with `error_code`, `debug_message` and `display_message`. (Same page)
- **Not stated:** rate limits, a revoke endpoint, a refresh token's lifetime. Snap's API schedules nothing.

## X: the API v2 (pay per use)

- **Sign-in:** OAuth 2.0 authorization code with PKCE (`S256` or `plain`), `https://x.com/i/oauth2/authorize`, the token
  at `https://api.x.com/2/oauth2/token`; a confidential client authenticates with its secret; an access token lasts two
  hours and a refresh token is given only for `offline.access`; an authorization code lasts 30 seconds; the redirect is
  matched exactly. Scopes include `tweet.read`, `tweet.write`, `users.read`, `offline.access`, `media.write`.
  ([Authorization code](https://docs.x.com/resources/fundamentals/authentication/oauth-2-0/authorization-code))
- **Upload:** `POST /2/media/upload/initialize` (`media_type`, `total_bytes`, `media_category` `tweet_video`) answers
  `data.id`; `POST /2/media/upload/{id}/append` per part (form `segment_index` from 0 and `media`, 5 MB or less, 8 MB at
  most); `POST /2/media/upload/{id}/finalize`; then `GET /2/media/upload?command=STATUS&media_id={id}` after
  `processing_info.check_after_secs` until `succeeded` or `failed`. The old `command=INIT/APPEND/FINALIZE` form is not to
  be used. A video is 20 minutes or 8 GB at most (more for Premium).
  ([Chunked media upload](https://docs.x.com/x-api/media/quickstart/media-upload-chunked.md))
- **Post:** `POST /2/tweets` with `text` and `media.media_ids`. (Same page)
- **Price:** X's API is sold per use in 2026; posting spends credits from the developer account. **Unconfirmed** what a
  video post costs (the pricing pages read are vendors'). X's API schedules nothing.

## Pinterest: the API v5 (video needs Standard access)

- **Media:** `POST https://api.pinterest.com/v5/media` with `media_type: video` answers `media_id`, `upload_url` and
  `upload_parameters`; the file is POSTed to `upload_url` as a multipart form with every upload parameter as given, then
  `GET /v5/media/{media_id}` until its status is `succeeded` (`registered`, `processing`, `failed`).
  ([Pinterest's generated client, MediaApi](https://github.com/pinterest/pinterest-python-generated-api-client/blob/main/docs/MediaApi.md),
  [MediaUpload](https://github.com/pinterest/pinterest-python-generated-api-client/blob/main/docs/MediaUpload.md); the
  status names from vendors' guides, **unconfirmed** on Pinterest's own reference, whose pages render in the browser only)
- **Pin:** `POST /v5/pins` with `board_id`, `title`, `description`, `link`, `alt_text` and
  `media_source: { source_type: "video_id", media_id, cover_image_url | cover_image_data + cover_image_content_type }`.
  ([PinCreate](https://github.com/pinterest/pinterest-python-generated-api-client/blob/main/docs/PinCreate.md),
  [PinMediaSourceVideoID](https://github.com/pinterest/pinterest-python-generated-api-client/blob/main/docs/PinMediaSourceVideoID.md))
  A cover by a moment of the video, `cover_image_key_frame_time`, is named by vendors and not by the generated client:
  **unconfirmed**; the cover is sent as an image (`cover_image_data`), which the client names.
- **Access:** video Pins cannot be made in the sandbox that trial access uses (vendors' guides, **unconfirmed** on
  Pinterest's own page); Standard access is Pinterest's review of the app.

## Medium: closed to new integrations

- Medium "will not issue any new integration tokens" and allows no new integrations; tokens issued before keep working.
  ([Medium's help page](https://help.medium.com/hc/en-us/articles/213480228))
- Its API is marked as no longer supported, and its own repository does not recommend using it.
  ([Medium's API docs](https://github.com/Medium/medium-api-docs))
- Medium publishes stories (text, images, embeds); it takes no video upload, so a clip could only be a story that embeds
  the clip where it already plays (its YouTube video, say). Nothing is built until the owner decides.
