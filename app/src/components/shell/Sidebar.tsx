'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';

import { capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { HELP, NAV, isActive, type NavItem } from '@/lib/nav';
import type { MemberRole } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { derivePlan } from '@/lib/studio/opportunities';
import { useView } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { UserCard } from '@/components/shell/UserCard';
import { Icon, Logomark } from '@/components/ui/Icon';
import { CountChip } from '@/components/ui/Pill';

/**
 * The rail.
 *
 * Counts appear only where the number is **actionable** — work waiting on the
 * reader. A count beside "Analytics" is decoration; a count beside "Pipeline" is
 * a queue. Badging everything is how a sidebar stops meaning anything, so most
 * items carry nothing at all.
 *
 * Every direction here is logical (`border-e`, `-start-4`), so the rail lands on
 * the correct edge in both reading directions without a second stylesheet.
 */
export function Sidebar({
  userName,
  email,
  handle,
  avatarUrl,
  role,
}: {
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  /** the role INSIDE the active organization — the same person can be an owner
      in one agency and a viewer in the next */
  role: MemberRole;
}) {
  const pathname = usePathname();
  const view = useView();
  const reduce = useReduce();
  const t = useT();

  /* `ready`, not "unfinished". The rail's numbers are a promise that the number
     is actionable, and a blocked step is by definition not — counting it would
     send the reader to a page to look at a lock. */
  const planReady = useMemo(
    () => derivePlan(view).steps.filter((s) => s.state === 'ready').length,
    [view],
  );

  const counts: Record<string, number | undefined> = {
    '/pipeline': view.clips.counts.draft + view.clips.counts.approved || undefined,
    '/calendar': view.publishing.overdue.length || undefined,
    '/opportunities': planReady || undefined,
    '/connections': view.connections.blocked.length || undefined,
  };

  const tones: Record<string, 'warn' | undefined> = {
    '/calendar': view.publishing.overdue.length > 0 ? 'warn' : undefined,
    '/connections': view.connections.blocked.length > 0 ? 'warn' : undefined,
  };

  return (
    <aside className="sticky top-0 z-30 hidden h-dvh shrink-0 flex-col gap-5 overflow-y-auto border-e border-ink-150 bg-white px-4 py-5 lg:flex lg:w-[236px]">
      {/*
        The account plate stands where the logomark and wordmark used to.

        A signed-in reader does not need to be told which product they are in on
        every page — they need to know who they are signed in as and what their
        plan allows. The rail's first item is the most-looked-at pixel in the
        product; spending it on a mark was spending it on the one fact already
        known.
      */}
      <UserCard userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

      {NAV.map((group) => (
        <Group
          key={group.labelKey}
          label={t(group.labelKey)}
          items={group.items}
          pathname={pathname}
          counts={counts}
          tones={tones}
          reduce={!!reduce}
        />
      ))}

      {/* `shrink-0` for the same reason the account plate carries it: this is a
          flex column with `overflow-y-auto`, and the default `flex-shrink: 1`
          compresses items below their content height once the nav is taller than
          the viewport — silently, because the blocks inside clip. */}
      <div className="mt-auto flex shrink-0 flex-col gap-4 pt-2">
        <Group label="" items={[HELP]} pathname={pathname} counts={{}} tones={{}} reduce={!!reduce} />
        <PipelineCard
          running={view.activity.running.length}
          queued={view.sources.queued.length}
          online={view.automation.online}
        />
      </div>
    </aside>
  );
}

function Group({
  label,
  items,
  pathname,
  counts,
  tones,
  reduce,
}: {
  label: string;
  items: NavItem[];
  pathname: string;
  counts: Record<string, number | undefined>;
  tones: Record<string, 'warn' | undefined>;
  reduce: boolean;
}) {
  const t = useT();
  return (
    <div className="shrink-0">
      {label ? <p className="eyebrow mb-2 px-[10px]">{label}</p> : null}
      <nav className="flex flex-col gap-px" aria-label={label || t('nav.help')}>
        {items.map((item) => {
          const on = isActive(pathname, item);
          const count = counts[item.href];
          const planned = item.capability ? capability(item.capability).state === 'planned' : false;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'group relative flex items-center gap-3 rounded-in px-[10px] py-[8px] text-body transition-colors duration-150 ease-brand',
                on ? 'bg-ink-100 font-semibold text-ink-900' : 'text-ink-500 hover:bg-ink-50 hover:text-ink-900',
              )}
            >
              {on ? (
                reduce ? (
                  <span className="absolute -start-4 bottom-2 top-2 w-rail rounded-full bg-brand-500" />
                ) : (
                  <motion.span
                    layoutId="nav-rail"
                    transition={T.med}
                    className="absolute -start-4 bottom-2 top-2 w-rail rounded-full bg-brand-500"
                  />
                )
              ) : null}

              <Icon
                name={item.icon}
                size={16}
                className={cn(
                  'shrink-0 transition-colors duration-150 ease-brand',
                  on ? 'text-ink-900' : 'text-ink-500 group-hover:text-ink-700',
                )}
              />
              <span className="truncate">{t(item.labelKey)}</span>

              {/* a nav item may admit that its page is not built — better said
                  here than discovered after the click */}
              {planned ? (
                <span className="ms-auto shrink-0 rounded-sm border border-dashed border-ink-300 px-[5px] py-px font-mono text-mono-xs text-ink-500">
                  {t('nav.soon')}
                </span>
              ) : count ? (
                <CountChip tone={tones[item.href]}>{count}</CountChip>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** the pinned accent surface — the wireframe's dark fill, doing a real job */
function PipelineCard({ running, queued, online }: { running: number; queued: number; online: boolean }) {
  const t = useT();
  return (
    <div className="on-ink relative overflow-hidden rounded-xl bg-ink-900 p-4 text-white">
      <span aria-hidden className="absolute inset-0 hatch-lt opacity-60" />
      <div className="relative flex flex-col gap-2">
        <span className="flex items-center gap-2">
          <span className="relative grid h-[22px] w-[22px] place-items-center rounded-full border border-white/40">
            <Icon name="automations" size={11} />
            {online && running > 0 ? (
              <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-lift" />
            ) : null}
          </span>
          <span className="font-mono text-mono-sm uppercase tracking-caps text-white/60">
            {t(online ? 'rail.factoryOn' : 'rail.factoryOff')}
          </span>
        </span>

        <p className="text-body font-semibold leading-snug">
          {running > 0
            ? t('rail.running', { n: running })
            : queued > 0
              ? t('rail.queued', { n: queued })
              : t('rail.noWork')}
        </p>

        <Link
          href="/studio"
          className="mt-1 grid h-[30px] place-items-center rounded-md border border-white/35 bg-white/10 text-xs font-medium transition-colors duration-150 ease-brand hover:bg-white/20"
        >
          {t('action.openStudio')}
        </Link>
      </div>
    </div>
  );
}
