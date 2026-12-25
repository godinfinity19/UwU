'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { springOf } from '@/lib/motion';
import { HELP, NAV, PLATFORM, isActive, type NavItem } from '@/lib/nav';
import type { MemberRole } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { setRailFolded, useRailFolded } from '@/lib/rail';
import { useView, useWorkspace } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { UserCard } from '@/components/shell/UserCard';
import { Icon, Logomark } from '@/components/ui/Icon';
import { CountChip } from '@/components/ui/Pill';

/**
 * The active item's capsule follows the person to the page they pick on its own spring: DesignBookmark's Sidebar
 * Collapse highlight (`side.js`, `Y = S(0, 380, 28)`).
 */
const PILL = springOf(380, 28);

/**
 * The rail. A glass pane on the cloud field; the active item is a white
 * capsule that slides to the page picked, and counts appear only where the
 * number is something to act on (an engine in error, a failed run).
 *
 * It folds to its icons and opens again (DesignBookmark's Sidebar Collapse, the
 * owner's word of 2026-11-18, ADR-124): its width, the names fading in one after
 * another as it opens and together as it folds, and the arrow turning over, each
 * on the reference's spring drawn as a CSS curve (`.rail` in `globals.css`), so
 * the first paint is already folded when this browser folded it (`lib/rail.ts`).
 * Folded, an item keeps its name for a screen reader and shows it on hover.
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
  const folded = useRailFolded();
  const t = useT();

  const tones: Record<string, 'warn' | undefined> = {
    '/engines': view.erroring.length > 0 ? 'warn' : undefined,
    '/runs': view.runs.failedRecently.length > 0 ? 'warn' : undefined,
  };
  // each name fades in one beat after the one above it: its place in the rail, counted across the groups
  let order = 2;
  const groups = NAV.map((group) => {
    const first = order;
    order += group.items.length + 1;
    return { group, first };
  });

  return (
    <aside id="rail" className="rail surface-sidenav sticky top-0 z-30 hidden h-dvh shrink-0 flex-col gap-5 overflow-y-auto overflow-x-hidden px-4 py-5 lg:flex">
      <div className="relative flex min-h-[34px] items-center">
        <Link href="/overview" className="rail-logo flex min-w-0 items-center gap-[10px] px-1" tabIndex={folded ? -1 : undefined}>
          <Logomark size={30} />
          <span className="rail-label flex min-w-0 flex-col leading-none" style={beat(0)}>
            <span className="text-card font-semibold tracking-tight text-ink-900">{t('app.name')}</span>
            <span className="mt-[3px] text-balance font-mono text-mono-xs uppercase tracking-caps text-ink-600">{t('app.tagline')}</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setRailFolded(!folded)}
          aria-expanded={!folded}
          aria-controls="rail"
          aria-label={t(folded ? 'rail.unfold' : 'rail.fold')}
          className="rail-toggle absolute top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-ink-600 transition-colors duration-150 ease-brand hover:bg-white/70 hover:text-ink-900"
        >
          <span className="rail-toggle-turn grid place-items-center rtl:-scale-x-100">
            <Icon name="chevron-left" size={16} strokeWidth={1.9} />
          </span>
        </button>
      </div>

      <UserCard userName={userName} email={email} handle={handle} avatarUrl={avatarUrl} role={role} />

      <div className="flex flex-col gap-4">
        {groups.map(({ group, first }) => (
          <Group
            key={group.labelKey}
            label={t(group.labelKey)}
            items={group.items}
            pathname={pathname}
            counts={view.counts}
            tones={tones}
            reduce={reduce}
            folded={folded}
            first={first}
          />
        ))}
      </div>

      <div className="mt-auto flex shrink-0 flex-col gap-3 pt-2">
        <Group
          label=""
          items={platformAdmin ? [HELP, PLATFORM] : [HELP]}
          pathname={pathname}
          counts={{}}
          tones={{}}
          reduce={reduce}
          folded={folded}
          first={order}
        />
        <EngineCard online={view.connected.length} />
      </div>
    </aside>
  );
}

/** A name's place in the fade-in, read by `.rail-label` in `globals.css`. */
function beat(index: number): CSSProperties {
  return { '--i': index } as CSSProperties;
}

function Group({
  label,
  items,
  pathname,
  counts,
  tones,
  reduce,
  folded,
  first,
}: {
  label: string;
  items: NavItem[];
  pathname: string;
  counts: Partial<Record<string, number>>;
  tones: Record<string, 'warn' | undefined>;
  reduce: boolean;
  folded: boolean;
  /** the first name's place in the fade-in */
  first: number;
}) {
  const t = useT();
  return (
    <div className="shrink-0">
      {label ? (
        <p className="rail-label eyebrow mb-1.5 truncate px-3" style={beat(first)}>
          {label}
        </p>
      ) : null}

      <nav className="flex flex-col gap-0.5" aria-label={label || t('nav.help')}>
        {items.map((item, index) => {
          const on = isActive(pathname, item);
          const count = counts[item.href];
          const name = t(item.labelKey);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? 'page' : undefined}
              // folded, the name is still the link's for a screen reader; a pointer is shown it on hover
              title={folded ? name : undefined}
              className={cn(
                'group relative flex items-center gap-3 rounded-in px-3 py-[8px] text-sm transition-[background-color,color] duration-150 ease-brand',
                on ? 'font-semibold text-ink-900' : 'font-medium text-ink-600 hover:bg-white/55 hover:text-ink-900',
              )}
            >
              {on ? <ActivePill reduce={reduce} /> : null}

              <Icon
                name={item.icon}
                size={16}
                strokeWidth={on ? 2 : 1.7}
                className={cn(
                  'relative shrink-0 transition-colors duration-150 ease-brand',
                  on ? 'text-brand-600' : 'text-ink-400 group-hover:text-brand-600',
                )}
              />
              <span className="rail-label relative truncate" style={beat(first + 1 + index)}>
                {name}
              </span>
              {count ? (
                <>
                  <span className="rail-label relative" style={beat(first + 1 + index)}>
                    <CountChip tone={tones[item.href]}>{count}</CountChip>
                  </span>
                  {/* folded, a count that needs acting on is a dot on its icon */}
                  <span aria-hidden className={cn('rail-dot absolute start-[26px] top-[6px] size-2 rounded-full', tones[item.href] ? 'bg-warning-lift' : 'bg-brand-mark')} />
                </>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** The active item's white capsule and its rail mark, sliding to the page picked. */
function ActivePill({ reduce }: { reduce: boolean }) {
  const mark = <span className="absolute inset-y-[9px] start-0 w-[3px] rounded-full bg-brand-mark" />;
  if (reduce) return <span className="absolute inset-0 rounded-in bg-white/85 shadow-hair">{mark}</span>;
  return (
    <motion.span layoutId="nav-pill" transition={PILL} className="absolute inset-0 rounded-in bg-white/85 shadow-hair">
      {mark}
    </motion.span>
  );
}

function EngineCard({ online }: { online: number }) {
  const t = useT();
  const { connectionsUnread } = useWorkspace();
  const on = online > 0;
  const unread = connectionsUnread && !on;
  return (
    <div className="rail-hide glass-tile relative overflow-hidden rounded-card p-3.5">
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
      <p className={cn('mt-2 text-body font-semibold leading-snug text-ink-900', !unread && 'truncate')}>
        {on ? t('rail.engines.on', { n: online }) : t(unread ? 'state.incomplete.title' : 'rail.engines.off')}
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
