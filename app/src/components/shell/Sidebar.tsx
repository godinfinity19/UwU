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
import { Icon } from '@/components/ui/Icon';
import { CountChip } from '@/components/ui/Pill';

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
  role: MemberRole;
}) {
  const pathname = usePathname();
  const view = useView();
  const reduce = useReduce();
  const t = useT();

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
    <aside className="sticky top-0 z-30 hidden h-dvh shrink-0 flex-col gap-5 overflow-y-auto border-e border-ink-150 bg-paper px-4 py-5 lg:flex lg:w-[244px]">
      <UserCard userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

      <div className="flex flex-col gap-4">
        {NAV.map((group, idx) => (
          <Group
            key={group.labelKey}
            index={idx + 1}
            label={t(group.labelKey)}
            items={group.items}
            pathname={pathname}
            counts={counts}
            tones={tones}
            reduce={!!reduce}
          />
        ))}
      </div>

      <div className="mt-auto flex shrink-0 flex-col gap-3 pt-2">
        <Group
          index={0}
          label=""
          items={[HELP]}
          pathname={pathname}
          counts={{}}
          tones={{}}
          reduce={!!reduce}
        />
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
  index,
  label,
  items,
  pathname,
  counts,
  tones,
  reduce,
}: {
  index: number;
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
      {label ? (
        <div className="mb-1.5 flex items-center gap-2 px-2">
          <span className="font-mono text-mono-xs font-bold text-brand-600">
            0{index}
          </span>
          <p className="truncate font-mono text-mono-xs font-semibold uppercase tracking-widest text-ink-500">
            {label}
          </p>
          <span aria-hidden className="h-px flex-1 bg-ink-150" />
        </div>
      ) : null}

      <nav
        className={cn(
          'flex flex-col gap-0.5',
          label && 'ms-2 border-s border-ink-200 ps-2',
        )}
        aria-label={label || t('nav.help')}
      >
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
                'group relative flex items-center gap-3 rounded-in px-2.5 py-[7px] text-xs transition-all duration-150 ease-brand',
                on
                  ? 'bg-white font-bold text-ink-900 shadow-hair'
                  : 'font-medium text-ink-600 hover:bg-white/70 hover:text-ink-900',
              )}
            >
              {on ? (
                reduce ? (
                  <span className="absolute -start-[9px] bottom-1.5 top-1.5 w-[2px] rounded-full bg-brand-500" />
                ) : (
                  <motion.span
                    layoutId="nav-rail"
                    transition={T.med}
                    className="absolute -start-[9px] bottom-1.5 top-1.5 w-[2px] rounded-full bg-brand-500"
                  />
                )
              ) : null}

              {/* 100% Flat Containerless Icon */}
              <Icon
                name={item.icon}
                size={16}
                strokeWidth={on ? 2.1 : 1.75}
                className={cn(
                  'shrink-0 transition-colors duration-150 ease-brand',
                  on ? 'text-brand-600' : 'text-ink-400 group-hover:text-brand-600',
                )}
              />
              <span className="truncate">{t(item.labelKey)}</span>

              {planned ? (
                <span className="ms-auto shrink-0 font-mono text-mono-xs text-ink-400">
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

function PipelineCard({ running, queued, online }: { running: number; queued: number; online: boolean }) {
  const t = useT();
  return (
    <div
      className="on-ink relative overflow-hidden rounded-card border border-ink-900 bg-ink-900 p-3.5 text-white shadow-card"
      style={{
        backgroundImage: 'linear-gradient(155deg, #0E0D10 0%, #17151C 100%)',
      }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          background: 'linear-gradient(90deg, transparent 0%, #E04F26 50%, transparent 100%)',
        }}
      />
      <div className="relative flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {/* Flat Containerless Icon — No Circle Wrapper */}
            <Icon name="automations" size={15} className="shrink-0 text-brand-lift" />
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-white/75">
              {t(online ? 'rail.factoryOn' : 'rail.factoryOff')}
            </span>
          </span>
          <span
            aria-hidden
            className={cn(
              'h-2 w-2 rounded-full',
              online ? 'bg-success-lift' : 'bg-white/30',
            )}
          />
        </div>

        <p className="truncate text-xs font-semibold leading-snug text-white/90">
          {running > 0
            ? t('rail.running', { n: running })
            : queued > 0
              ? t('rail.queued', { n: queued })
              : t('rail.noWork')}
        </p>

        <Link
          href="/studio"
          className="mt-0.5 flex h-[28px] items-center justify-between rounded-in border border-white/15 bg-white/[0.06] px-2.5 text-xs font-semibold text-white transition-colors duration-150 ease-brand hover:border-brand-500/50 hover:bg-brand-500/15"
        >
          <span>{t('action.openStudio')}</span>
          <Icon name="arrow-left" size={12} className="ltr:rotate-180 text-brand-lift" />
        </Link>
      </div>
    </div>
  );
}
