/**
 * The dashboard shell — the reference layout, wired to the real session.
 *
 * Split from `(dashboard)/layout.tsx` because that file must stay a Server
 * Component: it holds the auth gate and the one `loadStudioData()` call. This
 * half is the client tree — the palette's open state, the motion config, and the
 * `StudioProvider` every transplanted component binds to.
 *
 * Two things the design source did NOT have and this does:
 *
 *  · **`StatePlayground` is absent.** In the reference it sat here and could force
 *    every container into a chosen state. It is a review harness; shipping it
 *    would put a control that fabricates outages into production.
 *
 *  · **The identity is the signed-in user's**, passed down from the server, not
 *    the first `owner` row in the members table. Those are the same person in a
 *    single-seat workspace and different people the moment a second one exists.
 */
'use client';

import { MotionConfig } from 'framer-motion';
import { useState } from 'react';

import { EASE } from '@/lib/motion';
import type { MemberRole, OrgSummary } from '@/lib/org/types';
import { StudioProvider } from '@/lib/studio/provider';
import type { StudioData } from '@/lib/types';
import { ScrollProgress } from '@/components/motion/ScrollProgress';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { MobileNav } from '@/components/shell/MobileNav';
import { Overlays } from '@/components/shell/Overlays';
import { Sidebar } from '@/components/shell/Sidebar';
import { Topbar } from '@/components/shell/Topbar';

export function DashboardShell({
  data,
  dropped,
  degraded,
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
  data: StudioData;
  dropped: number;
  degraded: string[];
  loadedAt: string;
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  /** the tenant this request is acting as — already validated against membership */
  activeOrg: OrgSummary;
  orgs: OrgSummary[];
  /** the signed-in user's role INSIDE `activeOrg`, never a global role */
  role: MemberRole;
  children: React.ReactNode;
}) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  return (
    <StudioProvider data={data} dropped={dropped} degraded={degraded} loadedAt={loadedAt}>
      {/* one curve for every animation in the tree, set once */}
      <MotionConfig transition={{ ease: EASE, duration: 0.24 }} reducedMotion="user">
        <ScrollProgress />

        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:z-[95] focus:rounded-in focus:bg-ink-900 focus:px-4 focus:py-2 focus:text-body focus:text-white focus:start-4"
        >
          تخطَّ إلى المحتوى
        </a>

        <div className="mx-auto flex min-h-dvh max-w-shell">
          <Sidebar userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

          <div className="flex min-w-0 flex-1 flex-col border-ink-150 lg:border-e">
            <Topbar onOpenPalette={() => setPaletteOpen(true)} activeOrg={activeOrg} orgs={orgs} />
            <main
              id="main"
              className="flex flex-1 flex-col gap-5 bg-paper px-4 pb-24 pt-5 lg:px-6 lg:pb-28 lg:pt-6"
            >
              {children}
            </main>
            <MobileNav />
          </div>
        </div>

        {/* The activity capsule that used to float here is gone. It reported the
            same runs the header island now reports, and a fixed element pinned
            over the bottom of every page is a permanent tax on the last row of
            content for news that is usually "nothing is happening". */}
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <Overlays />
      </MotionConfig>
    </StudioProvider>
  );
}
