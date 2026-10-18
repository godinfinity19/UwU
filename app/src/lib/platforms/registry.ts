import type { SecretKey } from '@/lib/secrets'
import type { CredentialField, PlatformId, PlatformMeta } from './types'

/**
 * Static platform registry — the single source of truth for what each platform
 * needs to connect (Constitution §2: one source of truth). UI renders forms from
 * this; status/actions iterate its fields. Adding a platform = adding an entry.
 *
 * Type-only vault import: keys are literals checked against SecretKey at compile
 * time, so this module stays free of server-only runtime deps (client-safe).
 */

// Compile-time guarantee that every vaultKey is a real SECRET_KEYS value, so
// server actions can pass it straight to the vault without runtime guessing.
type RegistryField = CredentialField & { vaultKey: SecretKey }
type RegistryMeta = PlatformMeta & { fields: RegistryField[] }

/** Render/iteration order for the Connections page. */
export const PLATFORM_ORDER: PlatformId[] = ['youtube', 'facebook', 'instagram', 'threads', 'tiktok', 'snapchat']

export const PLATFORM_REGISTRY: Record<PlatformId, PlatformMeta> = {
  youtube: {
    id: 'youtube',
    labelAr: 'YouTube',
    brandColor: '#FF0000',
    docsUrl: 'https://developers.google.com/youtube/v3',
    descriptionAr: 'Sign in from the dashboard to publish videos and read channel analytics via YouTube Data API v3.',
    hasInsights: true,
    manualStepsAr: [
      'Open console.cloud.google.com and select an existing project or create a new one.',
      'Under "APIs & Services → Library", search for YouTube Data API v3 and click Enable.',
      'Under "Credentials → Create credentials → API key", copy the key (starts with AIza).',
      'For the Channel ID: YouTube Studio → Settings → Channel → Advanced settings → Channel ID (starts with UC).',
      'The manual key reads analytics only. Publishing requires OAuth sign-in because uploading a video requires channel owner authorization.',
    ],
    fields: [
      {
        vaultKey: 'youtube_data_api_key',
        labelAr: 'YouTube Data API Key',
        hintAr: 'Google Cloud Console → APIs → YouTube Data API v3 → API Key',
        placeholder: 'AIza…',
        secret: true,
        required: true,
      },
      {
        vaultKey: 'youtube_channel_id',
        labelAr: 'Channel ID',
        hintAr: 'YouTube Studio → Settings → Channel → Channel ID (starts with UC…)',
        placeholder: 'UCxxxxxxxxxxxxxxxxxxxxxx',
        secret: false,
        required: true,
      },
    ],
  },
  facebook: {
    id: 'facebook',
    labelAr: 'Facebook',
    brandColor: '#1877F2',
    docsUrl: 'https://developers.facebook.com/docs/video-api/guides/reels-publishing',
    descriptionAr: 'Sign in from the dashboard to publish Reels and read Page engagement via the Graph API.',
    hasInsights: true,
    manualStepsAr: [
      'You must be an admin of a Facebook Page — personal profiles cannot publish via the API.',
      'Open developers.facebook.com/tools/explorer and select your app from the top menu.',
      'Choose "Get Page Access Token" and grant the permissions: pages_show_list, pages_read_engagement, and pages_manage_posts.',
      'Copy the generated token — this is your "Page Access Token".',
      'For the Page ID: query /me/accounts in the same tool and copy the id field for your Page.',
      '⚠️ Explorer tokens are short-lived (~1 hour). OAuth sign-in exchanges it for a non-expiring Page token — use manual tokens for testing only.',
    ],
    fields: [
      {
        vaultKey: 'facebook_page_id',
        labelAr: 'Page ID',
        hintAr: 'From Page Settings → About, or from Graph API: /me/accounts',
        placeholder: '1234567890',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'facebook_page_token',
        labelAr: 'Page Access Token',
        hintAr: 'Graph API Explorer or System User token with pages_read_engagement + pages_show_list permissions',
        placeholder: 'EAAG…',
        secret: true,
        required: true,
      },
      {
        vaultKey: 'meta_app_id',
        labelAr: 'Meta App ID',
        hintAr: 'Meta App Dashboard → App Settings → Basic → App ID',
        secret: false,
        required: false,
      },
      {
        vaultKey: 'meta_app_secret',
        labelAr: 'Meta App Secret',
        hintAr: 'Meta App Dashboard → App Settings → Basic — used to exchange for a long-lived token',
        secret: true,
        required: false,
      },
    ],
  },
  instagram: {
    id: 'instagram',
    labelAr: 'Instagram',
    brandColor: '#E4405F',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api',
    descriptionAr:
      'Enabled automatically with Facebook — once you connect a Facebook Page linked to an Instagram professional account, the dashboard provisions the Business ID and token automatically (same Meta app).',
    hasInsights: false,
    manualStepsAr: [
      'Instagram is not connected separately in this product — it comes with Facebook (same Meta app, same token).',
      'Switch your Instagram account to a "Professional" account (Business or Creator) in the app settings.',
      'In your Facebook Page settings → "Linked Accounts", link your Instagram account to the Page.',
      'Come back and connect Facebook here — the dashboard fetches your Instagram Business ID automatically.',
    ],
    fields: [],
  },
  threads: {
    id: 'threads',
    labelAr: 'Threads',
    brandColor: '#000000',
    docsUrl: 'https://developers.facebook.com/docs/threads',
    descriptionAr: 'Publish posts via the official Threads API — using a standalone token separate from Facebook.',
    hasInsights: false,
    manualStepsAr: [
      'Threads has an API completely separate from Facebook — a Facebook token will not work here.',
      'In developers.facebook.com, create an app and add the "Threads API" product.',
      'Configure the Redirect URI and complete the authorization flow to obtain a Threads token (starts with TH).',
      'For the User ID: call GET /me on graph.threads.net with your token and copy the id field.',
      'Threads does not have automatic OAuth in the dashboard yet — manual keys are the only path today.',
    ],
    fields: [
      {
        vaultKey: 'threads_user_id',
        labelAr: 'Threads User ID',
        hintAr: 'From Threads API: GET /me on graph.threads.net',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'threads_access_token',
        labelAr: 'Threads Access Token',
        hintAr: 'Threads API uses a separate token from graph.threads.net — not your Facebook token',
        placeholder: 'TH…',
        secret: true,
        required: true,
      },
    ],
  },
  tiktok: {
    id: 'tiktok',
    labelAr: 'TikTok',
    brandColor: '#010101',
    docsUrl: 'https://developers.tiktok.com/doc/content-posting-api-get-started',
    descriptionAr:
      'Sign in from the dashboard to publish videos via the Content Posting API — starts with draft uploads and upgrades to direct public posting after App Audit.',
    hasInsights: false,
    manualStepsAr: [
      'Open developers.tiktok.com → Manage apps and select your app.',
      'Add both "Login Kit" and "Content Posting API" products.',
      'Under Login Kit, set the Redirect URI to: https://dashboard.uwumat9.com/auth/tiktok/callback — exact match.',
      'Enable scopes: user.info.basic, video.upload, and video.publish.',
      'From the app page, copy the Client Key and Client Secret.',
      '⚠️ TikTok does not accept a manual key for publishing — these credentials enable the OAuth button, and the token is obtained on sign-in.',
    ],
    fields: [
      {
        vaultKey: 'tiktok_client_key',
        labelAr: 'Client Key',
        hintAr:
          'developers.tiktok.com → Manage apps → your app → Client Key. Add Login Kit and Content Posting API with video.upload + video.publish + user.info.basic scopes.',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'tiktok_client_secret',
        labelAr: 'Client Secret',
        hintAr:
          'Same app page → Client Secret. Set Redirect URI to: https://dashboard.uwumat9.com/auth/tiktok/callback (for local testing: http://localhost:3000/auth/tiktok/callback) — after saving, click "Sign in with TikTok" and the token will be stored encrypted automatically.',
        secret: true,
        required: true,
      },
    ],
  },
  snapchat: {
    id: 'snapchat',
    labelAr: 'Snapchat',
    brandColor: '#FFFC00',
    docsUrl: 'https://developers.snap.com/api/marketing-api/Public-Profile-API/Overview',
    descriptionAr:
      'Sign in from the dashboard to publish Spotlight/Story videos to your Public Profile via the Public Profile API — API access is open and publishing works once you have a Public Profile.',
    hasInsights: false,
    manualStepsAr: [
      'Requires a Snapchat Public Profile + a Snapchat Business Manager account.',
      'Go to business.snapchat.com → Business Details → "Set up OAuth app".',
      'Set the Redirect URI to: https://dashboard.uwumat9.com/auth/snapchat/callback.',
      'Enable both scopes: snapchat-profile-api and snapchat-marketing-api — request both together.',
      'Copy the OAuth2 Client ID and Client Secret from the same page.',
      '⚠️ Snapchat’s publishing API is allowlist-gated — requests may be rejected even with valid credentials.',
    ],
    fields: [
      {
        vaultKey: 'snapchat_client_id',
        labelAr: 'OAuth2 Client ID',
        hintAr:
          'Snapchat Business Manager → Business Details → OAuth app setup → OAuth2 Client ID. Enable snapchat-marketing-api scope.',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'snapchat_client_secret',
        labelAr: 'OAuth2 Client Secret',
        hintAr:
          'Same OAuth app page → Client Secret. Set Redirect URI to: https://dashboard.uwumat9.com/auth/snapchat/callback (for local testing: http://localhost:3000/auth/snapchat/callback) — after saving, click "Sign in with Snapchat" and the token will be stored encrypted automatically.',
        secret: true,
        required: true,
      },
    ],
  },
} satisfies Record<PlatformId, RegistryMeta>
