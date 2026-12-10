'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { z } from 'zod';

import { fail, isFailure, ok, succeed, type ActionResult } from '@/lib/action-result';
import { isProduction, metaSettings } from '@/lib/env';
import { authorizeUrl, listPages, mayPublish } from '@/lib/meta/login';
import { keepMetaPage, removeAccount } from '@/lib/publishing/accounts';
import { CONNECT_COOKIE_TTL_MS, newState } from '@/lib/publishing/connect-state';
import { leavingWithAccount } from '@/lib/publishing/leaving';
import type { Leaving } from '@/lib/publishing/leaving-words';
import {
  META_COOKIE_TTL_MS,
  META_PICK_COOKIE,
  META_STATE_COOKIE,
  META_STATE_PATH,
  metaFailure,
  metaRedirectUri,
  pickSchema,
} from '@/lib/publishing/meta-flow';
import { seal, unseal } from '@/lib/publishing/sealed';
import { isSignInPlatform, openSignIn, revokeGrant, SIGN_IN_COOKIE, SIGN_IN_PATH, SIGN_IN_PLATFORMS } from '@/lib/publishing/sign-in';

import { session } from '../engines/access';

/**
 * ── Connecting the accounts clips are published to ───────────────────────────
 *
 * Each action checks `publishing.manage` on the server first: hiding a button hides nothing, and a server
 * action is a public endpoint. A token never leaves the server: the dialog's address goes to the browser,
 * the code comes back to the callback, and the choice of a Page is a Page's id (ADR-108). Every other platform
 * opens its own dialog the same way (ADR-118, `lib/publishing/sign-in/`).
 */

const PATH = '/publishing';
const pageIdSchema = z.string().regex(/^[0-9]{1,30}$/);
const accountIdSchema = z.guid();
const signInPlatformSchema = z.enum(SIGN_IN_PLATFORMS);

/** Meta's dialog for this person, with a fresh state sealed for the callback. The browser goes there itself (the CSP's `form-action` is 'self'). */
export async function startMetaConnect(): Promise<ActionResult<{ url: string }>> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const settings = metaSettings();
  if (!settings.ok) {
    console.error(`[publishing] Meta is not set up on this installation: ${settings.missing.join(', ')} missing`);
    return fail('pub.meta.unavailable');
  }

  const state = newState();
  const jar = await cookies();
  jar.set(META_STATE_COOKIE, seal({ state, orgId: s.orgId, userId: s.userId }, META_COOKIE_TTL_MS), {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: META_STATE_PATH,
    maxAge: META_COOKIE_TTL_MS / 1000,
  });
  return ok({ url: authorizeUrl({ appId: settings.appId, redirectUri: metaRedirectUri(), state, loginConfigId: settings.loginConfigId }) });
}

/** The Page this person chose, checked again against the Pages they manage now, kept with its Instagram account. */
export async function chooseMetaPage(pageId: string): Promise<ActionResult> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const id = pageIdSchema.safeParse(pageId);
  if (!id.success) return fail('err.invalid');
  const settings = metaSettings();
  if (!settings.ok) return fail('pub.meta.unavailable');

  const jar = await cookies();
  const pick = unseal(jar.get(META_PICK_COOKIE)?.value, pickSchema);
  if (!pick || pick.orgId !== s.orgId || pick.userId !== s.userId) return fail('pub.meta.expired');

  const pages = await listPages({ token: pick.token, appSecret: settings.appSecret });
  if (!pages.ok) return metaFailure(pages.error, 'checking the chosen Page');
  const page = pages.value.find((candidate) => candidate.id === id.data);
  if (!page || !mayPublish(page)) return fail('pub.meta.cannot');

  const kept = await keepMetaPage(s.orgId, s.userId, page);
  if (isFailure(kept)) return kept;
  // the user token did its one job: it could act on every Page this person manages, so it is not kept
  jar.delete({ name: META_PICK_COOKIE, path: '/' });
  revalidatePath(PATH);
  return kept.instagram ? succeed('pub.meta.doneBoth', { page: kept.page, instagram: kept.instagram }) : succeed('pub.meta.done', { page: kept.page });
}

/** Leave the choice of a Page without connecting anything. */
export async function discardMetaChoice(): Promise<ActionResult> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const jar = await cookies();
  jar.delete({ name: META_PICK_COOKIE, path: '/' });
  revalidatePath(PATH);
  return succeed('pub.meta.discarded');
}

/**
 * A platform's own dialog (YouTube, TikTok…) for this person, with a fresh state sealed for its callback alone
 * (ADR-118). The platform is read again here: a server action takes any value from anyone.
 */
export async function startPlatformConnect(platform: unknown): Promise<ActionResult<{ url: string }>> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const parsed = signInPlatformSchema.safeParse(platform);
  if (!parsed.success) return fail('err.invalid');
  const chosen = parsed.data;
  const opened = await openSignIn(chosen, s);
  if ('missing' in opened) {
    console.error(`[publishing] ${chosen} is not set up on this installation: ${opened.missing.join(', ')} missing`);
    return fail('pub.err.notSetUp');
  }
  const jar = await cookies();
  jar.set(SIGN_IN_COOKIE[chosen], opened.sealed, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: SIGN_IN_PATH[chosen],
    maxAge: CONNECT_COOKIE_TTL_MS / 1000,
  });
  return ok({ url: opened.url });
}

/**
 * What disconnecting an account takes with it, for the question asked in place to say before anyone presses (W-170):
 * the publications waiting here, which it cancels, and the Reels Facebook holds for later, which still go out.
 */
export async function readAccountLeaving(accountId: string): Promise<ActionResult<Leaving>> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const id = accountIdSchema.safeParse(accountId);
  if (!id.success) return fail('err.invalid');
  const leaving = await leavingWithAccount(s.orgId, id.data);
  return isFailure(leaving) ? leaving : ok(leaving);
}

/**
 * One account disconnected, with the Instagram account that publishes through it and what both published here. An
 * account signed in to through its platform's own OAuth has its grant revoked there too, so nothing here can post for it.
 */
export async function disconnectAccount(accountId: string): Promise<ActionResult> {
  const s = await session('publishing.manage');
  if (isFailure(s)) return s;
  const id = accountIdSchema.safeParse(accountId);
  if (!id.success) return fail('err.invalid');
  const removed = await removeAccount(s.orgId, id.data);
  if (isFailure(removed)) return removed;
  if (isSignInPlatform(removed.platform)) await revokeGrant(removed.platform, removed.tokens);
  revalidatePath(PATH);
  return succeed('pub.account.removed', { name: removed.name });
}
