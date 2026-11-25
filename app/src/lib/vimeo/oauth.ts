import 'server-only';

import { z } from 'zod';

import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { VIMEO_ACCEPT, VIMEO_API, VIMEO_ID, vimeoCall, vimeoErrorOf } from './api';

/**
 * ── A person's Vimeo sign-in (ADR-136) ───────────────────────────────────────
 *
 * Vimeo's authentication guide (developer.vimeo.com, read 2026-11-25): the authorization code grant, the dialog at
 * `api.vimeo.com/oauth/authorize` with the scopes and a state; the code exchanged at `/oauth/access_token` as JSON with
 * the app's Basic header, for a token that "remains active as long as we perceive that you're using it" (no end, no
 * refresh token, and a token Vimeo sees as inactive is deleted); the person may untick a scope, so the answer's scopes
 * are checked. The answer carries the whole user; its id is the end of its `uri`. `DELETE /tokens` revokes the token
 * the request is made with. No PKCE is named. Scopes: `upload` and `edit` to create and set a video, `private` (which
 * every scope beyond `public` needs) and `public`.
 */

export const VIMEO_AUTHORIZE_URL = `${VIMEO_API}/oauth/authorize`;
const TOKEN_URL = `${VIMEO_API}/oauth/access_token`;

export const VIMEO_SCOPES = ['public', 'private', 'upload', 'edit'] as const;

export type VimeoApp = { readonly clientId: string; readonly clientSecret: string };

/** Vimeo's dialog for this person, with the state the callback checks. */
export function vimeoAuthorizeUrl(input: { readonly clientId: string; readonly redirectUri: string; readonly state: string }): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    state: input.state,
    scope: VIMEO_SCOPES.join(' '),
  });
  return `${VIMEO_AUTHORIZE_URL}?${params.toString()}`;
}

const tokenAnswer = z.object({
  access_token: z.string().min(1).max(8192),
  scope: z.string().max(2000),
  user: z.object({
    uri: z.string().regex(/^\/users\/\d{1,20}$/),
    name: z.string().max(300),
  }),
});

export type VimeoUser = { readonly id: string; readonly name: string };

export type VimeoSignIn = { readonly token: string; readonly scopes: readonly string[]; readonly user: VimeoUser };

/** The code from Vimeo's dialog, exchanged for this person's token, with the scopes they allowed and their account. */
export async function exchangeVimeoCode(input: { readonly app: VimeoApp; readonly redirectUri: string; readonly code: string }): Promise<PlatformResult<VimeoSignIn>> {
  const answer = await platformCall(
    {
      url: TOKEN_URL,
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${input.app.clientId}:${input.app.clientSecret}`)}`, accept: VIMEO_ACCEPT },
      json: { grant_type: 'authorization_code', code: input.code, redirect_uri: input.redirectUri },
    },
    tokenAnswer,
    vimeoErrorOf,
  );
  if (!answer.ok) return answer;
  const { access_token: token, scope, user } = answer.value;
  const id = user.uri.slice('/users/'.length);
  return platformOk({
    token,
    scopes: scope.split(/\s+/).filter(Boolean),
    user: { id: VIMEO_ID.test(id) ? id : user.uri, name: oneLine(user.name) || id },
  });
}

/** The token withdrawn at Vimeo: the one the request is made with, and nothing else. */
export async function revokeVimeoToken(token: string): Promise<PlatformResult<void>> {
  const answer = await vimeoCall(token, { url: `${VIMEO_API}/tokens`, method: 'DELETE' }, z.unknown());
  return answer.ok ? platformOk(undefined) : answer;
}
