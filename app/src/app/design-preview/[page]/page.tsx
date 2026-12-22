import { notFound } from 'next/navigation';

import { isDesignPreviewEnabled } from '@/lib/env';
import { isLocale, type Locale } from '@/lib/i18n';
import { MEMBER_ROLES, type MemberRole } from '@/lib/org/types';
import { PrefsProvider } from '@/lib/prefs';
import { ACTIVE_FIXTURE, EMPTY_FIXTURE } from '@/lib/workspace/fixtures';
import { platformCopy } from '@/lib/platform/copy';
import { DashboardShell } from '@/components/shell/DashboardShell';
import { PlatformView } from '@/app/(dashboard)/platform/platform-view';

import { isPreviewPage } from './pages';
import { previewErasure, previewReviews } from './platform-preview';
import { PreviewPageBody } from './preview-pages';

export const dynamic = 'force-dynamic';

/**
 * The design preview — the dashboard shell on fixture data, with no session
 * and no database, so a page can be looked at (and screenshotted) in every
 * state. It exists only when `UWU_DESIGN_PREVIEW=1` is set at runtime; the
 * production Worker never sets it, so there it is a 404.
 *
 *   /design-preview/overview?state=empty|active&locale=en|ar&role=owner|admin|member|viewer
 *   /design-preview/workflow — the workflow viewer open over Engines, on a fixture
 *   /design-preview/clips — the clips panel with every run of the fixture open, answered by the preview
 *   /design-preview/platform — the platform page, as a platform administrator sees it; `state=active` with two
 *     handovers waiting and an account's erasure planned, `state=empty` with none and before any plan is read
 *
 * `role` shows what a less privileged member sees — controls their role may not
 * use are not offered (the server refuses them regardless).
 */
export default async function DesignPreviewPage(props: {
  params: Promise<{ page: string }>;
  searchParams: Promise<{ state?: string; locale?: string; role?: string }>;
}) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  if (!isDesignPreviewEnabled() || !isPreviewPage(params.page)) notFound();

  const data = searchParams.state === 'empty' ? EMPTY_FIXTURE : ACTIVE_FIXTURE;
  const locale: Locale = isLocale(searchParams.locale) ? searchParams.locale : 'en';
  const role: MemberRole = MEMBER_ROLES.find((r) => r === searchParams.role) ?? 'owner';
  const org = { id: '11111111-1111-4111-8111-111111111111', name: 'Acme Trading', slug: 'acme', avatarUrl: null, role, memberCount: data.memberCount };

  return (
    <PrefsProvider initialLocale={locale}>
      <DashboardShell
        data={data}
        dropped={0}
        incomplete={false}
        loadedAt="2026-10-23T08:15:00.000Z"
        userName="Zac"
        email="zac@example.com"
        handle="zac"
        avatarUrl={null}
        activeOrg={org}
        orgs={[org]}
        role={role}
        platformAdmin={params.page === 'platform'}
      >
        {params.page === 'platform' ? (
          <PlatformView
            copy={platformCopy(locale)}
            reviews={searchParams.state === 'empty' ? [] : previewReviews(locale)}
            erasure={searchParams.state === 'empty' ? null : previewErasure(locale)}
          />
        ) : (
          <PreviewPageBody page={params.page} empty={searchParams.state === 'empty'} />
        )}
      </DashboardShell>
    </PrefsProvider>
  );
}
