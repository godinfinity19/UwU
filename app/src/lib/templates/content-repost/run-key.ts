import 'server-only';

/**
 * ── The run key: what the engine's content-repost doors take ────────────────
 *
 * Each of the template's doors on the engine (start a run, where a run is, one
 * of its clips, stop a run) opens only to a JSON Web Token signed with the run key,
 * which the engine checks with its stored credential. The control plane keeps
 * no new secret for it: the key is derived from the connection's own webhook
 * secret, so the connection that signs a run's events is the one that can start
 * one, and "Set up" writes this same key into the engine's credential.
 *
 * The key never travels to a door. A token goes instead, minted exactly as the
 * media service mints its own (`addons/media/uwu_media/token.py`): it says what
 * it is for and stops being taken a minute after it was made. The engine keeps
 * the headers of a request that starts a run in its database, in clear, so what
 * rests there is worth nothing a minute later.
 *
 * WebCrypto only, so it runs on the Worker as it does under Node.
 */

/** What the derivation signs. A new version of the key is a new label, never a changed one. */
const RUN_KEY_LABEL = 'uwu content-repost run key v1';

/** How long a token is taken after it is made (`token.py`, `LIFETIME_SECONDS`). */
export const TOKEN_LIFETIME_SECONDS = 60;

const encoder = new TextEncoder();

async function hmacSha256(key: string, text: string): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(text)));
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Bytes as base64url without padding, the alphabet of a token's three parts (RFC 7515). */
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const part = (value: object): string => base64url(encoder.encode(JSON.stringify(value)));

/** A connection's run key: HMAC-SHA256 of the label, keyed with the connection's webhook secret, in hex. */
export async function deriveRunKey(webhookSecret: string): Promise<string> {
  return hex(await hmacSha256(webhookSecret, RUN_KEY_LABEL));
}

/**
 * A token for one request: HS256 over `{"alg":"HS256","typ":"JWT"}` and `{"sub":<purpose>,"iat":<s>,"exp":<s+60>}`,
 * the key's text as the HMAC key, as `token.py` writes it byte for byte.
 */
export async function mintRunToken(runKey: string, purpose: string, nowMs: number = Date.now()): Promise<string> {
  const issued = Math.floor(nowMs / 1000);
  const signingInput = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: purpose, iat: issued, exp: issued + TOKEN_LIFETIME_SECONDS })}`;
  return `${signingInput}.${base64url(await hmacSha256(runKey, signingInput))}`;
}
