import { UserFacingError } from '@/lib/errors';
import { getActiveOrg } from '@/lib/org/active';
import { checkMonthlyQuota, getOrgTier, type QuotaVerdict } from '@/lib/plans/quota';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { SubscriptionView } from './subscription-view';

export const dynamic = 'force-dynamic';

/**
 * The subscription page's server half: resolve the workspace, run the quota.
 *
 * The count is produced by `checkMonthlyQuota` — the same function the pipeline
 * calls before admitting a job — rather than by a query written for this page.
 * That is the whole point of the page: whatever number it shows is, by
 * construction, the number the gate will act on.
 *
 * The read happens here and not in the client because it goes through the
 * service-role client (the tier and the count are org facts, not user facts),
 * and because arriving with the HTML means the page needs no loading spinner of
 * its own — the only in-flight state left is the snapshot's `retry()`.
 *
 * A failed read degrades to the view's error card instead of a 500: a person on
 * their billing page during a database blip should see an error state with a retry, not
 * lose the whole page — the plan card and the comparison table need no query.
 */
export default async function CreditsPage() {
  const supabase = createSupabaseServerClient();
  const active = await getActiveOrg(supabase);

  let quota: QuotaVerdict | null = null;
  let failure: string | null = null;
  try {
    quota = await checkMonthlyQuota(active.orgId, await getOrgTier(active.orgId));
  } catch (error) {
    if (error instanceof UserFacingError) {
      failure = error.message;
    } else {
      // an unexpected shape still surfaces — silently rendering "0 used" on a
      // billing page would be inventing a favourable fact
      console.error('[credits] quota read failed:', error);
      failure = 'An unexpected error occurred while reading your quota — please try again shortly.';
    }
  }

  return <SubscriptionView quota={quota} failure={failure} />;
}
