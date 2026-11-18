import { cookies } from 'next/headers';

import { session } from '@/app/(dashboard)/engines/access';
import { isFailure } from '@/lib/action-result';
import { isProduction, metaSettings } from '@/lib/env';
import { platformLogLine } from '@/lib/publishing/platform-error';
import { exchangeCode, listPages, mayPublish } from '@/lib/meta/login';
import { keepMetaPage } from '@/lib/publishing/accounts';
import {
  META_COOKIE_TTL_MS,
  META_PICK_COOKIE,
  META_STATE_COOKIE,
  META_STATE_PATH,
  metaRedirectUri,
  pickSchema,
  stateSchema,
} from '@/lib/publishing/meta-flow';
import { sameState } from '@/lib/publishing/connect-state';
import { seal, unseal } from '@/lib/publishing/sealed';
import { dashboardUrl } from '@/lib/urls';

/**
 * Where Meta sends a person back after they allowed the app (ADR-108). The code is taken only with the state
 * the dashboard sealed for this person in this organisation, once: the state's cookie is spent on arrival.
 * One Page they may publish on is connected at once; several wait, with the user token sealed for ten
 * minutes, on the Publishing page. Whatever happens, the person lands on that page with a plain word for it;
 * Meta's own lines go to the server's log.
 */
export const dynamic = 'force-dynamic';

type Outcome = 'connected' | 'choose' | 'none' | 'denied' | 'failed';

const CODE_MAX = 4096;

function landOn(outcome: Outcome): Response {
  return new Response(null, { status: 303, headers: { Location: `${dashboardUrl()}/publishing?meta=${outcome}`, 'Cache-Control': 'no-store' } });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const jar = await cookies();
  const sealed = jar.get(META_STATE_COOKIE)?.value;
  jar.delete({ name: META_STATE_COOKIE, path: META_STATE_PATH });

  const expected = unseal(sealed, stateSchema);
  const state = url.searchParams.get('state');
  if (!expected || !state || !sameState(state, expected.state)) return landOn('failed');
  if (url.searchParams.has('error')) return landOn('denied');

  const code = url.searchParams.get('code');
  if (!code || code.length > CODE_MAX) return landOn('failed');

  const s = await session('publishing.manage');
  if (isFailure(s) || s.orgId !== expected.orgId || s.userId !== expected.userId) return landOn('failed');
  const settings = metaSettings();
  if (!settings.ok) return landOn('failed');

  const user = await exchangeCode({ appId: settings.appId, appSecret: settings.appSecret, redirectUri: metaRedirectUri(), code });
  if (!user.ok) {
    console.error(`[publishing] Meta's code was not exchanged: ${platformLogLine(user.error)}`);
    return landOn('failed');
  }
  const pages = await listPages({ token: user.value.token, appSecret: settings.appSecret });
  if (!pages.ok) {
    console.error(`[publishing] Meta's Pages were not listed: ${platformLogLine(pages.error)}`);
    return landOn('failed');
  }

  const usable = pages.value.filter(mayPublish);
  const only = usable.length === 1 ? usable[0] : undefined;
  if (usable.length === 0) return landOn('none');
  if (only) return landOn(isFailure(await keepMetaPage(s.orgId, s.userId, only)) ? 'failed' : 'connected');

  const pick = pickSchema.parse({ token: user.value.token, orgId: s.orgId, userId: s.userId });
  jar.set(META_PICK_COOKIE, seal(pick, META_COOKIE_TTL_MS), {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax',
    path: '/',
    maxAge: META_COOKIE_TTL_MS / 1000,
  });
  return landOn('choose');
}
