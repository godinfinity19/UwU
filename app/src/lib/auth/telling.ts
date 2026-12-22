import 'server-only';

import { reportServerTrouble } from '@/lib/observability/server';

/** Google's sign-in, offered on the sign-in page and not working: told to whoever runs the installation (ADR-203). */

/** The company's Google client has a setting missing here: nobody can sign in with Google until it is set. */
export function tellGoogleNotSetUp(missing: readonly string[]): void {
  reportServerTrouble('auth.setup', `[auth] Google sign-in is not set up on this installation: ${missing.join(', ')} missing`, 'error');
}

/** Google refused the code it had just given, or Supabase the token that code was traded for; `said` is never a token. */
export function tellGoogleRefused(step: 'code' | 'token', said: string): void {
  const line = step === 'code' ? "Google refused the sign-in's code" : "Supabase refused Google's ID token";
  reportServerTrouble('auth.sign-in', `[auth] ${line}: ${said}`, 'error', { step });
}
