import 'server-only';

import { areXPostsLimited } from '@/lib/env';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import type { RateLimitPolicy } from '@/lib/guardrails/window';
import type { MessageKey } from '@/lib/messages';
import { isPlatformAdmin } from '@/lib/platform/admins';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

import { hasXLink } from './options/compose';

/**
 * ── What goes out to X, counted before it is billed (ISSUES W-105) ───────────
 *
 * X bills the installation for every post, whoever it is for: $0.015, and $0.20 for one with a link (docs.x.com's
 * pricing, read 2026-11-21). So a post costs units, one or thirteen, and three counts stand before the call that is
 * billed: an account's day, its organisation's month and everyone's day. The first two are the owner's numbers of
 * 2026-11-21 (every organisation is on the first package until there is billing, but the operator's own); the third
 * is the breaker the owner asked for, which bounds what a fault of ours that repeats a post could spend: 500 units are $7.50.
 */

const PLAIN_UNITS = 1;
const LINK_UNITS = 13;

const DAY_MS = 24 * 60 * 60_000;
const MONTH_MS = 30 * DAY_MS;

const ACCOUNT_DAY: RateLimitPolicy = { limit: 10, windowMs: DAY_MS };
const ORGANISATION_MONTH: RateLimitPolicy = { limit: 60, windowMs: MONTH_MS };
const OPERATOR_MONTH: RateLimitPolicy = { limit: 500, windowMs: MONTH_MS };
const EVERYONE_DAY: RateLimitPolicy = { limit: 500, windowMs: DAY_MS };

/** The room that counts for every organisation together, named as no organisation is. */
const EVERYONE = 'every-organisation';

/** Whether a platform administrator owns the organisation: the operator's own workspace, never one an administrator only belongs to. */
async function isOperators(orgId: string): Promise<boolean> {
  const db = createSupabaseAdminClient();
  const { data } = await db.from('memberships').select('user_id').eq('org_id', orgId).eq('role', 'owner');
  return (data ?? []).some(({ user_id }) => isPlatformAdmin(user_id));
}

/** A post about to be asked of X: whose it is, and the words that say what it costs. */
export type XPostAsked = { readonly orgId: string; readonly accountId: string; readonly text: string };

/**
 * Takes a post's place in each count, asked right before X is; null when it may go, otherwise our word for why not. An
 * organisation whose owners could not be read counts as any other.
 */
export async function takeXPost({ orgId, accountId, text }: XPostAsked): Promise<MessageKey | null> {
  if (!areXPostsLimited()) return null;
  const units = hasXLink(text) ? LINK_UNITS : PLAIN_UNITS;
  if (!(await withinAllowance(orgId, `x-posts:${accountId}`, ACCOUNT_DAY))) return 'pub.err.xDay';
  const month = (await isOperators(orgId)) ? OPERATOR_MONTH : ORGANISATION_MONTH;
  if (!(await withinAllowance(orgId, 'x-units', month, units))) return 'pub.err.xMonth';
  if (!(await withinAllowance(EVERYONE, 'x-units', EVERYONE_DAY, units))) return 'pub.err.xPaused';
  return null;
}
