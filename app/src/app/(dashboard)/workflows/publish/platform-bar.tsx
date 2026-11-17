'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import type { KeyboardEvent } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { PLATFORM_IDS, PLATFORMS, platformStyle, type PlatformId } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { PLATFORM_ORDER, PLATFORM_REGISTRY, platformState, type SocialPlatformId } from '@/lib/publishing/platforms';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { useTabKeys } from '@/components/ui/Segmented';

import type { DraftAccount } from './draft';

/**
 * ── Every platform, in one row at the window's top (the owner's order of 2026-11-17) ──
 *
 * An account of a built platform is a capsule, grey until it is on and then in its platform's colours with a check on
 * its logo; a platform not built yet is a grey dot that names itself on hover and focus. Each is a tab: choosing one
 * shows only its own options under the row. Whether an account is published to is its own switch, in its options,
 * so choosing a tab never changes anything. A built platform with no account links to where one is connected.
 */

/** What the window shows under its platforms: an account's options, or what a platform not built yet will ask. */
export type View = `account:${string}` | `soon:${SocialPlatformId}`;

const isBranded = (id: SocialPlatformId): id is PlatformId => (PLATFORM_IDS as readonly string[]).includes(id);

/** The row's tabs in order: each account of the built platforms, then the platforms not built yet. */
export function viewsOf(accounts: readonly DraftAccount[]): View[] {
  const own: View[] = accounts.map((account) => `account:${account.id}` as const);
  const soon: View[] = PLATFORM_ORDER.filter((id) => platformState(id) === 'soon').map((id) => `soon:${id}` as const);
  return [...own, ...soon];
}

export const tabIdOf = (panelId: string, view: View): string => `${panelId}-${view.replace(':', '-')}`;

/** A platform's logo as its owner publishes it, or its initial until the file is in the project (`W-38`). */
function Logo({ id, size }: { id: SocialPlatformId; size: 'pill' | 'dot' }) {
  const brand = isBranded(id) ? PLATFORMS[id] : null;
  const box = size === 'pill' ? 'size-8' : 'size-full';
  if (!brand) {
    return <span className={cn('platform-logo grid place-items-center text-sm font-bold text-ink-500', box)}>{PLATFORM_REGISTRY[id].name.slice(0, 1)}</span>;
  }
  // the grey is laid on the logo with its ground, so Snap's yellow greys with its Ghost
  return (
    <span className={cn('platform-logo grid place-items-center overflow-hidden rounded-full', box)} style={{ background: brand.ground }}>
      <Image src={brand.logo} alt="" width={brand.width} height={brand.height} unoptimized className="size-[55%] object-contain" />
    </span>
  );
}

export function PlatformBar({
  accounts,
  chosen,
  view,
  onView,
  panelId,
}: {
  accounts: readonly DraftAccount[];
  chosen: readonly string[];
  view: View;
  onView: (next: View) => void;
  /** the panel the tabs show */
  panelId: string;
}) {
  const t = useT();
  const reduce = useReduce();
  const views = viewsOf(accounts);
  const { refs, onKeyDown } = useTabKeys(views, onView);
  const unconnected = PLATFORM_ORDER.filter((id) => platformState(id) === 'built' && !accounts.some((account) => account.platform === id));
  const tab = (target: View, index: number) => ({
    role: 'tab' as const,
    type: 'button' as const,
    id: tabIdOf(panelId, target),
    'aria-selected': view === target,
    'aria-controls': panelId,
    tabIndex: view === target ? 0 : -1,
    ref: (element: HTMLButtonElement | null) => {
      refs.current[index] = element;
    },
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => onKeyDown(event, index),
    onClick: () => onView(target),
  });

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="tablist" aria-label={t('pub.window.where')} className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {accounts.map((account, index) => {
          const on = chosen.includes(account.id) && !account.blocked;
          const brand = PLATFORMS[account.platform];
          return (
            <button
              key={account.id}
              {...tab(`account:${account.id}`, index)}
              data-on={on}
              style={platformStyle(account.platform)}
              className="platform-pill platform-theme flex h-11 max-w-[15rem] items-center gap-2 rounded-full pe-3.5 ps-1.5 text-start focus-visible:outline-offset-2"
            >
              <span className="relative shrink-0">
                <Logo id={account.platform} size="pill" />
                <AnimatePresence initial={false}>
                  {on ? (
                    <motion.span
                      key="on"
                      aria-hidden
                      initial={reduce ? false : { scale: 0 }}
                      animate={{ scale: 1 }}
                      exit={reduce ? { scale: 1 } : { scale: 0 }}
                      transition={T.med}
                      className="absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full text-white ring-2 ring-white"
                      style={{ background: brand.ink }}
                    >
                      <Icon name="check" size={10} strokeWidth={3} />
                    </motion.span>
                  ) : null}
                </AnimatePresence>
              </span>
              <span className="min-w-0">
                <bdi className="block truncate text-sm font-semibold leading-tight text-ink-900">{account.name}</bdi>
                <span className="block text-xs leading-tight text-ink-600">
                  {brand.name} · {on ? t('pub.window.on') : t('pub.window.off')}
                </span>
              </span>
            </button>
          );
        })}
        {views.length > accounts.length ? <span aria-hidden className="mx-1 hidden h-6 w-px bg-ink-200 sm:block" /> : null}
        {views.slice(accounts.length).map((target, offset) => {
          const id = target.slice('soon:'.length) as SocialPlatformId;
          const name = PLATFORM_REGISTRY[id].name;
          return (
            <button
              key={target}
              {...tab(target, accounts.length + offset)}
              aria-label={t('pub.window.lockedName', { platform: name })}
              className="platform-dot group relative size-8 shrink-0 rounded-full p-1.5 focus-visible:outline-offset-2 sm:size-9"
            >
              <Logo id={id} size="dot" />
              <span aria-hidden className="absolute -bottom-0.5 -end-0.5 grid size-4 place-items-center rounded-full bg-white text-ink-600 ring-1 ring-ink-150">
                <Icon name="lock" size={9} strokeWidth={2} />
              </span>
              {/* scaled to nothing until shown: a hidden tooltip near the window's edge must not widen what scrolls */}
              <span
                aria-hidden
                className="pointer-events-none absolute start-1/2 top-full z-10 mt-2 origin-top -translate-x-1/2 scale-0 whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-xs font-medium text-white opacity-0 transition-[opacity,transform] duration-150 ease-brand group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100 rtl:translate-x-1/2"
              >
                {t('pub.window.lockedName', { platform: name })}
              </span>
            </button>
          );
        })}
      </div>
      {unconnected.map((id) => (
        <Link
          key={id}
          href="/publishing"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-dashed border-ink-300 bg-white/70 px-3 text-sm font-medium text-ink-700 transition-colors duration-150 ease-brand hover:border-ink-400 hover:text-ink-900"
        >
          <Icon name="plus" size={13} />
          {t('pub.window.connect')}
          <span className="sr-only"> {PLATFORM_REGISTRY[id].name}</span>
        </Link>
      ))}
    </div>
  );
}
