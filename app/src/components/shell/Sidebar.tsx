'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { HELP, NAV, PLATFORM, isActive, type NavItem } from '@/lib/nav';
import type { MemberRole } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useView } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { UserCard } from '@/components/shell/UserCard';
import { Icon, Logomark } from '@/components/ui/Icon';
import { CountChip } from '@/components/ui/Pill';

/**
 * The rail. A glass pane on the cloud field; the active item is a white
 * capsule with a sliding rail mark, and counts appear only where the number
 * is something to act on (an engine in error, a failed run).
 */
export function Sidebar({
  userName,
  email,
  handle,
  avatarUrl,
  role,
  platformAdmin = false,
}: {
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  role: MemberRole;
  /** adds the platform page beside Help, for platform administrators only (ADR-087) */
  platformAdmin?: boolean;
}) {
  const pathname = usePathname();
  const view = useView();
  const reduce = useReduce();
  const t = useT();

  const tones: Record<string, 'warn' | undefined> = {
    '/engines': view.erroring.length > 0 ? 'warn' : undefined,
    '/runs': view.runs.failedRecently.length > 0 ? 'warn' : undefined,
  };

  return (
    <aside className="surface-sidenav sticky top-0 z-30 hidden h-dvh w-[252px] shrink-0 flex-col gap-5 overflow-y-auto px-4 py-5 lg:flex">
      <Link href="/overview" className="flex items-center gap-[10px] px-1">
        <Logomark size={30} />
        <span className="flex flex-col leading-none">
          <span className="text-card font-semibold tracking-tight text-ink-900">{t('app.name')}</span>
          <span className="mt-[3px] text-balance font-mono text-mono-xs uppercase tracking-caps text-ink-600">{t('app.tagline')}</span>
        </span>
      </Link>

      <UserCard userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

      <div className="flex flex-col gap-4">
        {NAV.map((group) => (
          <Group
            key={group.labelKey}
            label={t(group.labelKey)}
            items={group.items}
            pathname={pathname}
            counts={view.counts}
            tones={tones}
            reduce={reduce}
          />
        ))}
      </div>

      <div className="mt-auto flex shrink-0 flex-col gap-3 pt-2">
        <Group label="" items={platformAdmin ? [HELP, PLATFORM] : [HELP]} pathname={pathname} counts={{}} tones={{}} reduce={reduce} />
        <EngineCard online={view.connected.length} />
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
  counts: Partial<Record<string, number>>;
  tones: Record<string, 'warn' | undefined>;
  reduce: boolean;
}) {
  const t = useT();
  return (
    <div className="shrink-0">
      {label ? <p className="eyebrow mb-1.5 px-3">{label}</p> : null}

      <nav className="flex flex-col gap-0.5" aria-label={label || t('nav.help')}>
        {items.map((item) => {
          const on = isActive(pathname, item);
          const count = counts[item.href];
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'group relative flex items-center gap-3 rounded-in px-3 py-[8px] text-sm transition-[background-color,color,box-shadow] duration-150 ease-brand',
                on
                  ? 'bg-white/85 font-semibold text-ink-900 shadow-hair'
                  : 'font-medium text-ink-600 hover:bg-white/55 hover:text-ink-900',
              )}
            >
              {on ? (
                reduce ? (
                  <span className="absolute inset-y-[9px] start-0 w-[3px] rounded-full bg-brand-mark" />
                ) : (
                  <motion.span
                    layoutId="nav-rail"
                    transition={T.med}
                    className="absolute inset-y-[9px] start-0 w-[3px] rounded-full bg-brand-mark"
                  />
                )
              ) : null}

              <Icon
                name={item.icon}
                size={16}
                strokeWidth={on ? 2 : 1.7}
                className={cn(
                  'shrink-0 transition-colors duration-150 ease-brand',
                  on ? 'text-brand-600' : 'text-ink-400 group-hover:text-brand-600',
                )}
              />
              <span className="truncate">{t(item.labelKey)}</span>
              {count ? <CountChip tone={tones[item.href]}>{count}</CountChip> : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function EngineCard({ online }: { online: number }) {
  const t = useT();
  const on = online > 0;
  return (
    <div className="glass-tile relative overflow-hidden rounded-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <Icon name="engine" size={15} className="shrink-0 text-brand-600" />
          <span className="eyebrow">{t('nav.engines')}</span>
        </span>
        <span
          aria-hidden
          className={cn('h-2 w-2 rounded-full', on ? 'bg-success-lift shadow-[0_0_0_3px_rgb(16_185_129_/_0.18)]' : 'bg-ink-300')}
        />
      </div>
      <p className="mt-2 truncate text-body font-semibold leading-snug text-ink-900">
        {on ? t('rail.engines.on', { n: online }) : t('rail.engines.off')}
      </p>
      <Link
        href="/engines"
        className="mt-2.5 flex h-[30px] items-center justify-between rounded-in border border-white/70 bg-white/60 px-2.5 text-xs font-semibold text-ink-700 transition-colors duration-150 ease-brand hover:bg-white hover:text-ink-900"
      >
        <span>{t('rail.engines.cta')}</span>
        <Icon name="arrow-right" size={12} className="text-brand-600 rtl:rotate-180" />
      </Link>
    </div>
  );
}
