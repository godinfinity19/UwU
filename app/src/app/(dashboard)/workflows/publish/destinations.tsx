'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { SPRING } from '@/lib/motion';
import { brandOf, platformStyle, UNBRANDED_STYLE } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { PLATFORM_ORDER, PLATFORM_REGISTRY, platformState, type SocialPlatformId } from '@/lib/publishing/platforms';
import { useSteadyId } from '@/lib/steady-id';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformInkOf, platformNameOf } from '@/components/ui/PlatformLogo';
import { useTabKeys } from '@/components/ui/Segmented';

import type { DraftAccount } from '@/lib/publishing/draft';
import { groupedAccounts } from './send-model';

/**
 * ── Where a clip goes: one row of faces, and one "Connect" (the owner's word of 2026-11-18, ADR-122) ──
 *
 * Every connected account is a round face wearing its platform's own logo: grey until the clip goes there, then in
 * colour with a check on it. A Page and the Instagram account that came with it under one sign-in overlap, as one
 * pair. Each face is a tab: choosing one shows only that account's options under the row, and never changes where
 * the clip goes (its switch does). The row ends in the window's one "Connect", which opens sideways and shows what
 * is not connected yet, in grey: each sign-in once (Facebook and Instagram together), then the platforms to come,
 * locked. A new account takes its place in the row and "Connect" moves along for it.
 */

/** What the window shows under its row: an account's options, or what a platform not built yet will ask. */
export type View = `account:${string}` | `soon:${SocialPlatformId}`;

/** The row's tabs in order, as it stands them: each account, group by group. */
export function viewsOf(accounts: readonly DraftAccount[]): View[] {
  return groupedAccounts(accounts)
    .flat()
    .map((account) => `account:${account.id}` as const);
}

export const tabIdOf = (panelId: string, view: View): string => `${panelId}-${view.replace(':', '-')}`;

/** The view a window opens on: the first account the clip goes to, else the first account, else nothing. */
export function firstView(accounts: readonly DraftAccount[], chosen: readonly string[]): View {
  const order = viewsOf(accounts);
  const going = order.find((view) => accounts.some((account) => view === `account:${account.id}` && chosen.includes(account.id) && !account.blocked));
  // no tab at all (no account): the panel shows nothing
  return going ?? order[0] ?? 'account:';
}

/** The sign-ins a built platform is connected through, in the page's order: Facebook and Instagram are one. */
const SIGN_INS: readonly (readonly SocialPlatformId[])[] = [['facebook', 'instagram'], ['tiktok'], ['youtube'], ['x'], ['snapchat'], ['pinterest']];

/** The sign-ins that would add an account the row does not have yet, on a platform the window publishes to. */
function offersFor(accounts: readonly DraftAccount[], takes: ReadonlySet<SocialPlatformId>): readonly (readonly SocialPlatformId[])[] {
  const has = new Set<SocialPlatformId>(accounts.map((account) => account.platform));
  return SIGN_INS.filter((group) => group.every((id) => platformState(id) === 'built') && group.some((id) => takes.has(id) && !has.has(id)));
}

const SOON: readonly SocialPlatformId[] = PLATFORM_ORDER.filter((id) => platformState(id) === 'soon');

/** A face's words, shown above it to a pointer and a keyboard; scaled to nothing until then, so it never widens what scrolls. */
function Tip({ children }: { children: string }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute start-1/2 top-full z-20 mt-2 origin-top -translate-x-1/2 scale-0 whitespace-nowrap rounded-md bg-ink-900 px-2 py-1 text-xs font-medium text-white opacity-0 transition-[opacity,transform] duration-150 ease-brand group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100 rtl:translate-x-1/2"
    >
      {children}
    </span>
  );
}

/**
 * One part of "Connect": it opens sideways with the button and downwards on a phone, its content keeping its one line
 * while it opens (`.connect-tray`). The part beside the button sits flush with it; the platforms to come are a part of
 * their own, so when the row is too narrow for both they move to a line of their own instead of being cut off.
 */
function Tray({ id, open, beside, children }: { id: string; open: boolean; beside: boolean; children: ReactNode }) {
  return (
    <div id={id} className="connect-tray w-full sm:w-auto" data-open={open}>
      <div className="min-h-0 min-w-0 overflow-hidden" inert={!open}>
        <ul className={cn('flex w-0 min-w-full flex-wrap items-center gap-2 pb-2 pe-3 ps-3 pt-1 sm:w-max sm:min-w-0 sm:flex-nowrap', beside ? 'sm:py-0 sm:ps-0' : 'sm:py-1.5')}>
          {children}
        </ul>
      </div>
    </div>
  );
}

export function Destinations({
  accounts,
  chosen,
  view,
  onView,
  panelId,
  platforms = PLATFORM_ORDER,
}: {
  accounts: readonly DraftAccount[];
  chosen: readonly string[];
  view: View;
  onView: (next: View) => void;
  /** the panel the tabs show */
  panelId: string;
  /** the platforms this window publishes to: "Connect" offers only theirs (a story's window, Facebook and Instagram) */
  platforms?: readonly SocialPlatformId[];
}) {
  const t = useT();
  const reduce = useReduce();
  const trayId = useSteadyId();
  const [open, setOpen] = useState(false);
  const groups = groupedAccounts(accounts);
  const views = viewsOf(accounts);
  const { refs, onKeyDown } = useTabKeys(views, onView);
  const takes = new Set(platforms);
  const offers = offersFor(accounts, takes);
  const soon = SOON.filter((id) => takes.has(id));
  const trayIds = [offers.length > 0 ? `${trayId}-offers` : null, soon.length > 0 ? `${trayId}-soon` : null].filter(Boolean).join(' ');

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1.5 pt-2">
      <div role="tablist" aria-label={t('pub.window.where')} className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AnimatePresence initial={false} mode="popLayout">
          {groups.map((group) => (
            <motion.span key={group[0]?.id} layout={!reduce} transition={SPRING.settle} className="flex items-center -space-x-2 rtl:space-x-reverse">
              {group.map((account) => {
                const target: View = `account:${account.id}`;
                const at = views.indexOf(target);
                const on = chosen.includes(account.id) && !account.blocked;
                const brand = brandOf(account.platform);
                const state = account.blocked ? t('pub.dock.blocked') : on ? t('pub.window.on') : t('pub.window.off');
                const words = t('pub.dock.face', { platform: platformNameOf(account.platform), name: account.name, state });
                return (
                  <motion.button
                    key={account.id}
                    layout={!reduce}
                    initial={reduce ? false : { scale: 0 }}
                    // the one shown stands forward; the lift is the motion's, since it also writes this element's transform
                    animate={{ scale: 1, y: view === target && !reduce ? -2 : 0 }}
                    whileHover={reduce ? undefined : { y: -2 }}
                    transition={SPRING.pop}
                    role="tab"
                    type="button"
                    id={tabIdOf(panelId, target)}
                    aria-selected={view === target}
                    aria-controls={panelId}
                    tabIndex={view === target ? 0 : -1}
                    ref={(element: HTMLButtonElement | null) => {
                      refs.current[at] = element;
                    }}
                    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => onKeyDown(event, at)}
                    onClick={() => onView(target)}
                    data-on={on}
                    style={brand ? platformStyle(brand.id) : UNBRANDED_STYLE}
                    className="dest-face platform-theme group size-10 shrink-0 focus-visible:outline-offset-4"
                  >
                    <PlatformLogo id={account.platform} box="size-10 rounded-full" greys />
                    <AnimatePresence initial={false}>
                      {on ? (
                        <motion.span
                          key="on"
                          aria-hidden
                          initial={reduce ? false : { scale: 0 }}
                          animate={{ scale: 1 }}
                          exit={reduce ? { scale: 1 } : { scale: 0 }}
                          transition={SPRING.pop}
                          className="absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full text-white ring-2 ring-white"
                          style={{ background: platformInkOf(account.platform) }}
                        >
                          <Icon name="check" size={10} strokeWidth={3} />
                        </motion.span>
                      ) : account.blocked ? (
                        <motion.span
                          key="blocked"
                          aria-hidden
                          initial={reduce ? false : { scale: 0 }}
                          animate={{ scale: 1 }}
                          exit={reduce ? { scale: 1 } : { scale: 0 }}
                          transition={SPRING.pop}
                          className="absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full bg-warning-ink text-white ring-2 ring-white"
                        >
                          <Icon name="alert" size={9} strokeWidth={2.5} />
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                    <span className="sr-only">{words}</span>
                    <Tip>{words}</Tip>
                  </motion.button>
                );
              })}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>

      <motion.div layout={!reduce} transition={SPRING.settle} data-open={open} className="flex max-w-full flex-wrap items-center rounded-card border border-ink-200 bg-white max-sm:data-[open=true]:w-full">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={trayIds || undefined}
          onClick={() => setOpen((now) => !now)}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink-800 transition-colors duration-150 ease-brand hover:text-ink-900"
        >
          <Icon name="plus" size={14} strokeWidth={2} className={cn('transition-transform duration-300 ease-brand', open && 'rotate-45')} />
          {t('pub.window.connect')}
        </button>
        {offers.length > 0 ? (
          <Tray id={`${trayId}-offers`} open={open} beside>
            {offers.map((group) => {
              const names = group.map((id) => PLATFORM_REGISTRY[id].name);
              const words = names.length === 2 ? t('pub.connect.two', { first: names[0] ?? '', second: names[1] ?? '' }) : t('pub.connect.one', { platform: names[0] ?? '' });
              return (
                <li key={group.join('+')}>
                  <a
                    href="/publishing"
                    target="_blank"
                    rel="noopener"
                    className="group relative flex items-center -space-x-2 rounded-full p-1 transition-transform duration-150 ease-brand hover:-translate-y-0.5 rtl:space-x-reverse"
                  >
                    {group.map((id) => (
                      <PlatformLogo key={id} id={id} box="size-7 rounded-full ring-2 ring-white" greys />
                    ))}
                    <span aria-hidden className="absolute -bottom-0.5 -end-0.5 grid size-4 place-items-center rounded-full bg-brand-600 text-white ring-2 ring-white">
                      <Icon name="plus" size={9} strokeWidth={3} />
                    </span>
                    <span className="sr-only">
                      {words} {t('clips.clip.newTab')}
                    </span>
                    <Tip>{words}</Tip>
                  </a>
                </li>
              );
            })}
          </Tray>
        ) : null}
        {soon.length > 0 ? (
          <Tray id={`${trayId}-soon`} open={open} beside={offers.length === 0}>
            {soon.map((id) => {
              const target: View = `soon:${id}`;
              const words = t('pub.window.lockedName', { platform: PLATFORM_REGISTRY[id].name });
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onView(target)}
                    aria-pressed={view === target}
                    data-chosen={view === target}
                    style={UNBRANDED_STYLE}
                    className="dest-face group relative block size-7 focus-visible:outline-offset-4"
                  >
                    <PlatformLogo id={id} box="size-7 rounded-full text-xs" greys quiet />
                    <span aria-hidden className="absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full bg-white text-ink-600 ring-1 ring-ink-150">
                      <Icon name="lock" size={9} strokeWidth={2} />
                    </span>
                    <span className="sr-only">{words}</span>
                    <Tip>{words}</Tip>
                  </button>
                </li>
              );
            })}
          </Tray>
        ) : null}
      </motion.div>
      {open ? (
        <p className="w-full text-xs text-ink-600">
          {offers.length > 0 ? t('pub.connect.hint') : t('pub.connect.all')}{' '}
          <a href="/publishing" target="_blank" rel="noopener" className="font-medium text-brand-700 underline-offset-2 hover:underline">
            {t('pub.connect.manage')}
            <span className="sr-only"> {t('clips.clip.newTab')}</span>
          </a>
        </p>
      ) : null}
    </div>
  );
}
