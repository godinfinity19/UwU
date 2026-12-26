'use client';

import { MotionConfig } from 'framer-motion';
import { useState } from 'react';

import { EASE } from '@/lib/motion';
import { RoleProvider } from '@/lib/org/role-context';
import type { MemberRole, OrgSummary } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { WorkspaceProvider } from '@/lib/workspace/provider';
import type { WorkspaceData } from '@/lib/workspace/types';
import { LiveUpdates } from '@/components/live/LiveUpdates';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { MobileNav } from '@/components/shell/MobileNav';
import { Overlays } from '@/components/shell/Overlays';
import { PageOutlet } from '@/components/shell/PageOutlet';
import { Sidebar } from '@/components/shell/Sidebar';
import { Topbar } from '@/components/shell/Topbar';
import { UploadProvider, type UploadsInitial } from '@/components/uploads/upload-provider';

/**
 * The dashboard shell — the client half of the layout.
 *
 * Split from `(dashboard)/layout.tsx` because that file must stay a Server
 * Component: it holds the auth gate and the one `loadWorkspace()` call. This
 * half is the client tree — the palette's open state, the motion config, and
 * the `WorkspaceProvider` every component binds to.
 *
 * The identity is the signed-in user's, passed down from the server, and the
 * role is the user's role INSIDE the active org — never a global role.
 */
export function DashboardShell({
  data,
  dropped,
  incomplete,
  connectionsUnread,
  installsUnread,
  runsUnread,
  serversUnread,
  loadedAt,
  isShedding,
  userName,
  email,
  handle,
  avatarUrl,
  activeOrg,
  orgs,
  role,
  platformAdmin = false,
  live = false,
  uploadsInitial,
  children,
}: {
  data: WorkspaceData;
  dropped: number;
  /** some of the workspace could not be read; the server logged which part and why */
  incomplete: boolean;
  connectionsUnread?: boolean;
  installsUnread?: boolean;
  runsUnread?: boolean;
  serversUnread?: boolean;
  loadedAt: string;
  /** passed on to the live updates: the server sheds load */
  isShedding?: boolean;
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  activeOrg: OrgSummary;
  orgs: OrgSummary[];
  role: MemberRole;
  /** whether the signed-in person is a platform administrator — decided on the server (ADR-087) */
  platformAdmin?: boolean;
  /** keep the page live (ADR-091): only a signed-in person's real dashboard, never a design preview */
  live?: boolean;
  /** the design preview's uploads, drawn with no network; a real dashboard passes none */
  uploadsInitial?: UploadsInitial;
  children: React.ReactNode;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const t = useT();

  return (
    <WorkspaceProvider data={data} dropped={dropped} incomplete={incomplete} connectionsUnread={connectionsUnread} installsUnread={installsUnread} runsUnread={runsUnread} serversUnread={serversUnread} loadedAt={loadedAt}>
      <RoleProvider role={role}>
        {/* above the pages, so an upload goes on when its window closes or the person moves to another page */}
        <UploadProvider initial={uploadsInitial} scope={activeOrg.id}>
          {/* one curve for every animation in the tree, set once */}
          <MotionConfig transition={{ ease: EASE, duration: 0.24 }} reducedMotion="user">
            <ScrollProgress />
            {live ? <LiveUpdates orgId={activeOrg.id} loadedAt={loadedAt} isShedding={isShedding} /> : null}

            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:z-[95] focus:rounded-in focus:bg-ink-900 focus:px-4 focus:py-2 focus:text-body focus:text-white focus:start-4"
            >
              {t('a11y.skip')}
            </a>

            {/* the window's whole width (the owner's word of 2026-11-18): the rail stands at the window's edge and the
                bar spans what is left. A page's own column stops at `max-w-content`, so on a very wide screen its
                lines stay readable and the sky shows beside it, never beside the rail */}
            <div className="flex min-h-dvh">
              <Sidebar userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} platformAdmin={platformAdmin} />

              <div className="flex min-w-0 flex-1 flex-col">
                <Topbar onOpenPalette={() => setPaletteOpen(true)} activeOrg={activeOrg} orgs={orgs} platformAdmin={platformAdmin} />
                <main id="main" className="mx-auto flex w-full max-w-content flex-1 flex-col gap-5 px-4 pb-24 pt-4 lg:px-8 lg:pb-16 lg:pt-6">
                  <PageOutlet>{children}</PageOutlet>
                </main>
                <MobileNav />
              </div>
            </div>

            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
            <Overlays role={role} />
          </MotionConfig>
        </UploadProvider>
      </RoleProvider>
    </WorkspaceProvider>
  );
}
