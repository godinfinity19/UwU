import { cookies } from 'next/headers';

import { session } from '@/app/(dashboard)/engines/access';
import { isFailure } from '@/lib/action-result';
import { finishSignIn, SIGN_IN_COOKIE, SIGN_IN_PATH, type SignInPlatform } from '@/lib/publishing/sign-in';
import { dashboardUrl } from '@/lib/urls';

/**
 * Where YouTube's and TikTok's dialogs send a person back (ADR-118). The state's cookie is spent on arrival, the
 * person must still hold `publishing.manage` in the organisation that started the sign-in, and they land on the
 * Publishing page with one of our words for what happened (`lib/publishing/sign-in.ts`).
 */
export function signInCallback(platform: SignInPlatform): (request: Request) => Promise<Response> {
  return async (request) => {
    const jar = await cookies();
    const sealed = jar.get(SIGN_IN_COOKIE[platform])?.value;
    jar.delete({ name: SIGN_IN_COOKIE[platform], path: SIGN_IN_PATH[platform] });
    const s = await session('publishing.manage');
    const outcome = await finishSignIn(platform, { url: new URL(request.url), sealed, who: isFailure(s) ? null : s, nowMs: Date.now() });
    return new Response(null, { status: 303, headers: { Location: `${dashboardUrl()}/publishing?${platform}=${outcome}`, 'Cache-Control': 'no-store' } });
  };
}
