import 'server-only';

import { z } from 'zod';

import { fail, type Failure } from '@/lib/action-result';
import type { MetaError } from '@/lib/meta/graph';
import { listPages, mayPublish } from '@/lib/meta/login';
import { dashboardUrl } from '@/lib/urls';

import { platformErrorKey, platformLogLine } from './platform-error';
import { unseal } from './sealed';

/**
 * ── The steps of Meta's sign-in the route and the actions share ──────────────
 *
 * The dashboard opens Meta's dialog with a fresh state sealed in a cookie for the callback's path; the
 * callback takes the code only with that state, from the same person in the same organisation. When the
 * person manages several Pages, their user token waits sealed in a second cookie while they choose, and
 * only the chosen Page's token is kept (ADR-108).
 */

export const META_STATE_COOKIE = 'uwu_meta_state';
export const META_PICK_COOKIE = 'uwu_meta_pick';
/** The path the state cookie is sent on: the callback's, and no other. */
export const META_STATE_PATH = '/auth/facebook';
/** How long a sign-in may take, from the dialog to the choice of a Page. */
export const META_COOKIE_TTL_MS = 10 * 60_000;

export const stateSchema = z.object({ state: z.string().min(32).max(128), orgId: z.string().min(1), userId: z.string().min(1) });
export const pickSchema = z.object({ token: z.string().min(1).max(4096), orgId: z.string().min(1), userId: z.string().min(1) });

/** The address Meta sends the person back to, registered with the app. */
export function metaRedirectUri(): string {
  return `${dashboardUrl()}/auth/facebook/callback`;
}

/** Meta's refusal in our words; its own line goes to the server's log, never to a page (ADR-087). */
export function metaFailure(error: MetaError, where: string): Failure {
  if (error.kind !== 'expired' && error.kind !== 'permission' && error.kind !== 'limit') {
    console.error(`[publishing] ${where}: Meta answered ${platformLogLine(error)}`);
  }
  return fail(platformErrorKey(error));
}

/** A Page as the choice screen shows it: its name, its Instagram account, and whether it can be published to. Never a token. */
export type PageChoice = {
  readonly id: string;
  readonly name: string;
  readonly instagram: string | null;
  readonly canPublish: boolean;
};

/**
 * The Pages waiting to be chosen from, read live with the sealed user token: a Page renamed or an Instagram
 * account linked while the person chose shows as it is now. Null when nothing is waiting for this person in
 * this organisation.
 */
export async function pendingChoice(
  sealedPick: string | undefined,
  who: { readonly orgId: string; readonly userId: string },
  appSecret: string,
): Promise<readonly PageChoice[] | Failure | null> {
  const pick = unseal(sealedPick, pickSchema);
  if (!pick || pick.orgId !== who.orgId || pick.userId !== who.userId) return null;
  const pages = await listPages({ token: pick.token, appSecret });
  if (!pages.ok) return metaFailure(pages.error, 'listing the Pages to choose from');
  return pages.value.map((page) => ({
    id: page.id,
    name: page.name?.trim() || page.id,
    instagram: page.instagram_business_account?.username ?? (page.instagram_business_account ? page.instagram_business_account.id : null),
    canPublish: mayPublish(page),
  }));
}
