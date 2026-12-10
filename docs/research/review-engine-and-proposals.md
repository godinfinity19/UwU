# The reviewer's engine and the approved proposals: what the sources say (2026-12-09)

One research agent (Opus 5.5, medium effort) read the primary sources below for the owner's question about Google's
reviewer and for the proposals he approved on 2026-12-09 («موافق على عمل كل اقتراحاتك»). Its report is a claim, not a
measurement. **Re-read by me** marks a fact I opened on its owner's page or file myself before writing it here; the
rest is the agent's word, to be re-read before code leans on it.

## 1. What YouTube's audit asks of a test account

- **Re-read by me** (the form, https://support.google.com/youtube/contact/yt_api_form, Section 4, read in the
  built-in browser on 2026-12-10): «Provide credentials with FULL access to all features, including
  premium/enterprise. The account should have sample data.» And: «If the application requires login, valid working
  test credentials should be provided … and if the application does not have a demo account … an end-to-end
  screencast link must be provided in Section 6».
- **Re-read by me** (same form, Section 5): «For Video Uploading or Internal Company tools, static UI screenshots
  alone are not sufficient. Please provide either (a) a complete, working upload script (not a code snippet) or (b) an
  end-to-end screencast link/recording demonstrating the full upload flow through to the final uploaded video live on
  YouTube.»
- YouTube API Services Developer Policies III.H (https://developers.google.com/youtube/terms/developer-policies):
  provide «account(s) necessary to access all features or functions of the current, in-production version(s) of your
  API Clients». Quoted in ISSUES `INF-36` before this note.
- **Not found on any primary page:** whether an auditor connects their own Google account and channel or needs one
  from the developer.

**What follows for UwUMat9.** The «Google Review» workspace has no engine, no channel and no run (`INF-36`), so it
does not have «sample data», and a reviewer can connect a channel and nothing more. A complete answer gives the
workspace an engine of its own (never customer zero's n8n, `W-165`), one finished run with clips, and a test channel
already connected, with the screencast kept.

## 2. A second n8n on the same Docker host (agent's word, docs.n8n.io)

- A separate container with its own `/home/node/.n8n` volume and database, its own `N8N_ENCRYPTION_KEY`, its own
  port, `N8N_HOST`, `N8N_EDITOR_BASE_URL` and `N8N_WEBHOOK_URL` (`WEBHOOK_URL` is deprecated from 2.35.0), and
  `N8N_PROXY_HOPS=1` behind the tunnel.
- The owner can be preset from the environment (`N8N_INSTANCE_OWNER_MANAGED_BY_ENV`, a bcrypt
  `N8N_INSTANCE_OWNER_PASSWORD_HASH`); an API key is created only in the UI («Instance settings > n8n API»). No
  documented CLI or environment path creates one.
- Cloudflare Tunnel: a remotely managed tunnel takes another «Published application» route in the dashboard; a
  locally managed one takes another ingress rule (before the catch-all) and `cloudflared tunnel route dns`.

## 3. Pinterest

- **Re-read by me** (pinterest/api-description, `v5/openapi.yaml`, version 5.32.0, `GET /boards/{board_id}`,
  operationId `boards/get`): scope `boards:read`; `403` «The user might not have the necessary permissions for a
  resource»; `404` «The requested resource could not be found on this server». The error `code` for a deleted board
  is not documented: read 404 as gone and 403 as not this account's.
- Developer guidelines (https://policy.pinterest.com/en/developer-guidelines, quoted word for word in `BUG-49`):
  «if your app allows end users to schedule Pin publishing, the end user must choose each Pin to be published».

## 4. Vimeo

- **Re-read by me** (vimeo/openapi, `api.yaml` version 3.4, `POST /videos/{video_id}/pictures`, operationId
  `create_video_thumbnail`): body `application/vnd.vimeo.picture+json` with `time` («Creates an image of the video
  from the given time offset») and `active` («Whether the image created by the **time** field should be the default
  thumbnail»); `201` «The thumbnail was created»; scope `upload`. Whether it fails before transcoding finishes is not
  documented: call it once the video's transcode is complete.

## 5. YouTube caching and quota (agent's word)

- III.E.4: «API Clients may temporarily store limited amounts of Non-Authorized Data … but not longer than 30
  calendar days». A 24-hour cache of `videoCategories.list` and `i18nLanguages.list` sits inside it.
- `videoCategories.list` and `i18nLanguages.list` cost 1 unit each (determine_quota_cost).

## 6. Meta: a Reel scheduled at Meta (agent's word)

- The Page videos edge: deleting there is refused and points to the Video node. That `DELETE /{video-id}` with the
  Page token cancels a scheduled Reel is **not** quoted from a primary page, and listing scheduled Reels is not
  documented. So a window that removes an account says that such a Reel must be deleted in Facebook.

## 7. Sending to several accounts, and retries (agent's word)

- Workers: «up to six connections simultaneously waiting for response headers» per invocation (why the lanes are
  three accounts wide).
- Next.js: «Next.js dispatches Server Actions one at a time per client … If you need parallel work, do it inside a
  single Server Action … or use a Route Handler». A route handler has no built-in Origin check.
- Postiz runs one durable workflow per post per channel and never retries a publish (`maximumAttempts: 1`); Mixpost
  runs one job per account in a batch with `allowFailures()`, reads each provider's rate-limit headers and releases a
  job for the time they give, keyed per account or per app.

## 8. Supabase Storage (agent's word)

- `list()` returns one level (a prefix is a folder entry), `limit` defaults to 100, files carry `created_at`.
- `remove()`: `MAX_OBJECTS_PER_REQUEST = 1000` in the storage server (`src/storage/limits.ts`), a default a hosted
  tenant may override.

## Not found on a primary page

Auditors' own channel versus ours; a list of audit rejection reasons; reviewer test accounts in Google's OAuth
verification help; a headless n8n API key; Pinterest's error code for a deleted board; Vimeo before transcoding;
Meta cancelling a scheduled Reel; per-item streaming from a server action; Gemini's output languages for audio and
video; a maximum `limit` for Storage `list()`.
