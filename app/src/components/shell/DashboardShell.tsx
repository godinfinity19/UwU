'use client';

import { MotionConfig } from 'framer-motion';
import { useState } from 'react';

import { EASE } from '@/lib/motion';
import { RoleProvider } from '@/lib/org/role-context';
import type { MemberRole, OrgSummary } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { WorkspaceProvider } from '@/lib/workspace/provider';
import type { WorkspaceData, WorkspaceTable } from '@/lib/workspace/types';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { MobileNav } from '@/components/shell/MobileNav';
import { Overlays } from '@/components/shell/Overlays';
import { Sidebar } from '@/components/shell/Sidebar';
import { Topbar } from '@/components/shell/Topbar';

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
  degraded,
  failed,
  loadedAt,
  userName,
  email,
  handle,
  avatarUrl,
  activeOrg,
  orgs,
  role,
  children,
}: {
  data: WorkspaceData;
  dropped: number;
  degraded: WorkspaceTable[];
  failed: { table: WorkspaceTable; message: string }[];
  loadedAt: string;
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  activeOrg: OrgSummary;
  orgs: OrgSummary[];
  role: MemberRole;
  children: React.ReactNode;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const t = useT();

  return (
    <WorkspaceProvider data={data} dropped={dropped} degraded={degraded} failed={failed} loadedAt={loadedAt}>
      <RoleProvider role={role}>
        {/* one curve for every animation in the tree, set once */}
        <MotionConfig transition={{ ease: EASE, duration: 0.24 }} reducedMotion="user">
          <ScrollProgress />

          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:z-[95] focus:rounded-in focus:bg-ink-900 focus:px-4 focus:py-2 focus:text-body focus:text-white focus:start-4"
          >
            {t('a11y.skip')}
          </a>

          <div className="mx-auto flex min-h-dvh max-w-shell">
            <Sidebar userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

            <div className="flex min-w-0 flex-1 flex-col">
              <Topbar onOpenPalette={() => setPaletteOpen(true)} activeOrg={activeOrg} orgs={orgs} />
              <main id="main" className="flex flex-1 flex-col gap-5 px-4 pb-24 pt-4 lg:px-8 lg:pb-16 lg:pt-6">
                {children}
              </main>
              <MobileNav />
            </div>
          </div>

          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <Overlays role={role} />
        </MotionConfig>
      </RoleProvider>
    </WorkspaceProvider>
  );
}
