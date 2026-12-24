import { cookies } from 'next/headers';

import { session } from '@/app/(dashboard)/engines/access';
import { isFailure } from '@/lib/action-result';
import { finishExportConsent, isExportConsent } from '@/lib/google-way';
import { SIGN_IN_COOKIE, SIGN_IN_PATH } from '@/lib/publishing/sign-in';
import { dashboardUrl } from '@/lib/urls';

import { signInCallback } from '../../platform-callback';

/**
 * Where Google sends a person back, from either of two consents: to publish to their YouTube channel (ADR-118), or to
 * have Google hand their videos over (ADR-215). A second address would start Google's brand review again, so the state
 * sealed in the one cookie says which it was, and neither code is ever taken for the other's.
 */
export const dynamic = 'force-dynamic';

const connectChannel = signInCallback('youtube');

export async function GET(request: Request): Promise<Response> {
  const sealed = (await cookies()).get(SIGN_IN_COOKIE.youtube)?.value;
  return isExportConsent(sealed) ? handVideosOver(request, sealed) : connectChannel(request);
}

/** The export's consent, back on the page it was asked for from, with the video that was picked. */
async function handVideosOver(request: Request, sealed: string | undefined): Promise<Response> {
  (await cookies()).delete({ name: SIGN_IN_COOKIE.youtube, path: SIGN_IN_PATH.youtube });
  const s = await session('publishing.manage');
  const { outcome, videoRowId } = await finishExportConsent({ url: new URL(request.url), sealed, who: isFailure(s) ? null : s, nowMs: Date.now() });
  const back = new URLSearchParams({ google: outcome, ...(videoRowId ? { video: videoRowId } : {}) });
  return new Response(null, { status: 303, headers: { Location: `${dashboardUrl()}/workflows/long-to-shorts?${back}`, 'Cache-Control': 'no-store' } });
}
