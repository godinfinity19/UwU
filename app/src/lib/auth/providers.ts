import 'server-only';

import { z } from 'zod';

import { databaseFetch, doorHeaders } from '@/lib/database/door';
import { databaseHome, isSupabaseConfigured } from '@/lib/env';

/**
 * ── Which outside sign-ins Supabase Auth takes (ISSUES BUG-34) ──────────────
 *
 * `signInWithOAuth` builds Supabase's address in the browser's client without asking the server, so a provider
 * switched off in Supabase Auth sends the person to a bare JSON error ("Unsupported provider: provider is not
 * enabled") instead of Google. Supabase's public settings page (`/auth/v1/settings`, the anon key in `apikey`)
 * says which providers are on; a page offers the Google button only when this reads "on" or "unknown", and the
 * action that starts the sign-in asks again before it sends anyone anywhere.
 */

export type ProviderState = 'on' | 'off' | 'unknown';

const settingsAnswer = z.object({ external: z.object({ google: z.boolean().optional() }).passthrough() });

/** One answer serves a minute in an isolate: a provider switched on in Supabase shows within that. */
const REMEMBER_MS = 60_000;
const TIMEOUT_MS = 3_000;

let remembered: { readonly url: string; readonly atMs: number; readonly google: boolean } | null = null;

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Whether Supabase Auth takes a Google sign-in now: "unknown" when its settings could not be read. */
export async function googleSignInState(nowMs: number = Date.now(), fetcher: Fetcher = fetch): Promise<ProviderState> {
  if (!isSupabaseConfigured()) return 'off';
  const { url } = databaseHome();
  if (remembered?.url === url && nowMs - remembered.atMs < REMEMBER_MS) return remembered.google ? 'on' : 'off';
  const google = await readGoogleSetting(fetcher);
  if (google === null) return 'unknown';
  remembered = { url, atMs: nowMs, google };
  if (!google) console.warn('[auth] Google sign-in is switched off in Supabase Auth, so the sign-in pages do not offer it.');
  return google ? 'on' : 'off';
}

async function readGoogleSetting(fetcher: Fetcher): Promise<boolean | null> {
  try {
    const home = databaseHome();
    const headers = { apikey: home.anonKey, ...doorHeaders(home) };
    const response = await databaseFetch(fetcher as typeof fetch)(`${home.url}/auth/v1/settings`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      console.warn(`[auth] Supabase Auth's settings answered HTTP ${response.status}`);
      return null;
    }
    const parsed = settingsAnswer.safeParse(await response.json());
    if (!parsed.success) {
      console.warn('[auth] Supabase Auth\'s settings did not have the expected shape');
      return null;
    }
    return parsed.data.external.google === true;
  } catch (error) {
    console.warn(`[auth] Supabase Auth's settings could not be read: ${error instanceof Error ? error.name : 'unknown error'}`);
    return null;
  }
}
