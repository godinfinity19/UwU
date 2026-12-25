/** Without this one nothing is handed over: with another, every sealed secret in the database is lost. */
export const VAULT_KEY_NAME = 'TOKEN_ENCRYPTION_KEY'

/**
 * Every setting the server gets from the Worker, and nothing else: the names `lib/env.ts` and the settings readers
 * beside it read. The database's keys and Cloudflare's are not here, and neither is what the Wrangler file already says
 * in the open.
 */
export const HANDED_NAMES = [
  VAULT_KEY_NAME,
  'TOKEN_ENCRYPTION_KEY_PREVIOUS',
  'PLATFORM_ADMIN_USER_IDS',
  'YOUTUBE_OAUTH_CLIENT_ID',
  'YOUTUBE_OAUTH_CLIENT_SECRET',
  'META_APP_SECRET',
  'TIKTOK_CLIENT_KEY',
  'TIKTOK_CLIENT_SECRET',
  'X_CLIENT_ID',
  'X_CLIENT_SECRET',
  'SNAPCHAT_CLIENT_ID',
  'SNAPCHAT_CLIENT_SECRET',
  'PINTEREST_APP_ID',
  'PINTEREST_APP_SECRET',
  'VIMEO_CLIENT_ID',
  'VIMEO_CLIENT_SECRET',
  'EDITOR_GEMINI_KEY',
  'X_POST_LIMITS',
  'DOOR_TRIALS',
  'OPS_COMMAND_KEY',
  'OPS_START_FENCE',
  'OPS_AGENT_DOOR',
  'OPS_RELEASE_KEY',
  'OPS_REINSTALL',
  'VAULT_CALL_DOOR',
] as const

export type HandedName = (typeof HANDED_NAMES)[number]
