import 'server-only';

import { z } from 'zod';

import { GRAPH_VERSION, graphCall, metaOk, type MetaAuth, type MetaResult } from './graph';

/**
 * ── Signing in with Meta, and the Pages it opens ─────────────────────────────
 *
 * One sign-in serves Facebook and Instagram (ADR-108, from the clip era's Path A, ADR-030): the person allows
 * the app, the code becomes a long-lived user token, and that token lists the Pages they manage, each with
 * its own token and the Instagram professional account linked to it. A Page's token publishes to the Page and
 * to that account, and it does not expire while the user token it came from was long-lived.
 */

/**
 * What publishing a Reel to a Page and to its Instagram account needs, and nothing kept "in case": Meta's App
 * Review asks each permission to be shown in use. `business_management` is there because, without it,
 * `/me/accounts` leaves out the Instagram account of a Page a business portfolio owns. A Reel's cover and an A/B
 * test of its versions need `pages_manage_engagement` and `pages_read_user_content` (ADR-117, the owner's word of
 * 2026-11-17); the app's Facebook Login for Business configuration must name them too, and a Page connected before
 * them is connected again for them.
 */
export const META_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_manage_engagement',
  'pages_read_user_content',
  'instagram_basic',
  'instagram_content_publish',
  'business_management',
] as const;

export type AuthorizeInput = {
  readonly appId: string;
  readonly redirectUri: string;
  readonly state: string;
  /** the app's Facebook Login for Business configuration, which carries the permissions itself */
  readonly loginConfigId: string | null;
};

/** Meta's sign-in dialog: with the app's configuration when it has one, with the permissions otherwise. */
export function authorizeUrl(input: AuthorizeInput): string {
  const params = new URLSearchParams({
    client_id: input.appId,
    redirect_uri: input.redirectUri,
    state: input.state,
    response_type: 'code',
  });
  if (input.loginConfigId) {
    params.set('config_id', input.loginConfigId);
    params.set('override_default_response_type', 'true');
  } else {
    params.set('scope', META_SCOPES.join(','));
  }
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

const tokenSchema = z.object({
  access_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive().optional(),
});

export type UserToken = { readonly token: string; readonly expiresAt: string };

/** How long a long-lived user token lasts when Meta does not say: about sixty days. */
const LONG_LIVED_SECONDS = 60 * 24 * 3600;

export type ExchangeInput = {
  readonly appId: string;
  readonly appSecret: string;
  readonly redirectUri: string;
  readonly code: string;
  readonly now?: Date;
};

/** The dialog's code, as a long-lived user token: the code for a short-lived token, that for a long-lived one. */
export async function exchangeCode(input: ExchangeInput): Promise<MetaResult<UserToken>> {
  const short = await graphCall(
    {
      method: 'GET',
      path: '/oauth/access_token',
      params: { client_id: input.appId, redirect_uri: input.redirectUri, client_secret: input.appSecret, code: input.code },
    },
    tokenSchema,
  );
  if (!short.ok) return short;

  const long = await graphCall(
    {
      method: 'GET',
      path: '/oauth/access_token',
      params: {
        grant_type: 'fb_exchange_token',
        client_id: input.appId,
        client_secret: input.appSecret,
        fb_exchange_token: short.value.access_token,
      },
    },
    tokenSchema,
  );
  if (!long.ok) return long;

  const seconds = long.value.expires_in ?? LONG_LIVED_SECONDS;
  const now = input.now ?? new Date();
  return metaOk({ token: long.value.access_token, expiresAt: new Date(now.getTime() + seconds * 1000).toISOString() });
}

const NUMERIC_ID = /^[0-9]{1,30}$/;

/** The most Pages read from one person: far above any real person, and a ceiling on what Meta's answer may hold. */
const MAX_PAGES = 100;

const pageSchema = z.object({
  id: z.string().regex(NUMERIC_ID),
  name: z.string().max(200).optional(),
  access_token: z.string().min(1).max(4096).optional(),
  tasks: z.array(z.string().max(64)).max(50).optional(),
  instagram_business_account: z
    .object({ id: z.string().regex(NUMERIC_ID), username: z.string().max(100).optional() })
    .optional(),
});

const pagesSchema = z.object({ data: z.array(pageSchema).max(MAX_PAGES) });

export type MetaPage = z.infer<typeof pageSchema>;

const PAGE_FIELDS = 'id,name,access_token,tasks,instagram_business_account{id,username}';

/** The Pages this person manages, each with its token and linked Instagram account, as Meta lists them. */
export async function listPages(auth: MetaAuth): Promise<MetaResult<readonly MetaPage[]>> {
  const pages = await graphCall(
    { method: 'GET', path: '/me/accounts', params: { fields: PAGE_FIELDS, limit: String(MAX_PAGES) }, auth },
    pagesSchema,
  );
  return pages.ok ? metaOk(pages.value.data) : pages;
}

/** Whether a Page can be published to: it came with a token, and Meta says this person may create content on it. */
export function mayPublish(page: MetaPage): boolean {
  if (!page.access_token) return false;
  // `tasks` is absent on some answers: absence is not a refusal (the clip era's lesson)
  return page.tasks ? page.tasks.includes('CREATE_CONTENT') : true;
}
