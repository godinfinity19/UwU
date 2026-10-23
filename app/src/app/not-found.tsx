import { readLocale } from '@/lib/locale-server';
import { PrefsProvider } from '@/lib/prefs';
import { appUrl, dashboardUrl } from '@/lib/urls';

import { NotFoundView } from './not-found-view';

/**
 * Every address nothing answers, on either host — in the visitor's language
 * from the first byte, like the rest of the product (the root layout reads the
 * request already, so this costs a cookie read). Off the configured hosts
 * (local work) both links stay relative.
 */
export default async function NotFound() {
  return (
    <PrefsProvider initialLocale={await readLocale()}>
      <NotFoundView homeHref={appUrl() || '/'} dashboardHref={`${dashboardUrl()}/overview`} />
    </PrefsProvider>
  );
}
