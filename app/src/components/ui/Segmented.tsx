'use client';

import { motion } from 'framer-motion';
// eslint-disable-next-line no-restricted-syntax -- reason: a name for framer-motion's shared layout, never written to the page; a second id would move the pill to a new layout
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { Icon, type IconName } from '@/components/ui/Icon';

export type SegItem<T extends string> = {
  key: T;
  label: string;
  /** shown before the label by the `page` look */
  icon?: IconName;
  /** a small picture before the label in any look (a platform's logo); decorative, the label names the tab */
  mark?: ReactNode;
  /** rendered as a dashed outline + a hint that clicking repairs instead of filters */
  disabledReason?: string;
};

/**
 * `filter` is the small capsule row that narrows a list. `page` is a page's own tabs, after the owner's frame-14
 * design (2026-11-16): a white paper bar, an icon and a word for each tab, the open one in the brand's soft tint
 * (the owner's word of 2026-12-05: no control is black).
 */
type Look = 'filter' | 'page';

/**
 * The `page` look: the radii are concentric, the open tab's 14 inside the bar's 20 with 6 between them. The bar sits
 * inside a band of glass, so it is a white tile with no blur of its own (a pane inside a pane is a tile). The open
 * tab is the logo's cream with its pink deepened for the words, 7.2:1, and a hairline of its peach.
 */
const PAGE = {
  bar: 'gap-1 rounded-card bg-white/90 p-1.5 shadow-hair ring-1 ring-[color:var(--paper-line)]',
  /** its side padding is set where it is drawn: `cn` resolves no conflict, so a narrower one cannot be laid over it */
  item: 'flex items-center gap-2.5 rounded-lg px-4 py-3 text-sub font-medium',
  on: 'font-semibold text-brand-700',
  off: 'text-ink-700 hover:bg-ink-50 hover:text-ink-900',
  pill: 'rounded-lg bg-brand-50 shadow-hair ring-1 ring-inset ring-brand-200',
} as const;

/**
 * The tabs pattern's keys, one implementation for every tablist (this one, the publish window's platforms): ←/→
 * (mirrored right to left), ↑/↓, Home and End move to a tab and select it, as selection follows focus here.
 */
export function useTabKeys<T extends string>(
  keys: readonly T[],
  onChange: (next: T) => void,
): { refs: { current: (HTMLButtonElement | null)[] }; onKeyDown: (e: KeyboardEvent<HTMLButtonElement>, i: number) => void } {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const { dir: readingDir } = usePrefs();

  const move = (from: number, dir: 1 | -1 | 'home' | 'end') => {
    const n = keys.length;
    const next = dir === 'home' ? 0 : dir === 'end' ? n - 1 : (from + dir + n) % n;
    const key = keys[next];
    if (key === undefined) return;
    onChange(key);
    refs.current[next]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    /**
     * The horizontal keys are mirrored under RTL, the vertical ones are not.
     * The tabs are laid out by a plain `inline-flex` row, so in Arabic item 0
     * is drawn at the physical *right* — an unmirrored ArrowRight would move
     * focus leftwards, away from where the key points. Selection follows focus
     * here, so every mis-stepped key also re-filters the page.
     */
    const step: 1 | -1 = readingDir === 'rtl' ? -1 : 1;
    const map: Record<string, 1 | -1 | 'home' | 'end'> = {
      ArrowRight: step,
      ArrowDown: 1,
      ArrowLeft: -step as 1 | -1,
      ArrowUp: -1,
      Home: 'home',
      End: 'end',
    };
    const dir = map[e.key];
    if (!dir) return;
    e.preventDefault();
    move(i, dir);
  };

  return { refs, onKeyDown };
}

/**
 * One tablist implementation for the whole product (hero state preview, Ideas /
 * Plans, goal period, platform badges). Full keyboard support: ←/→/Home/End move
 * selection, the indicator is a single shared layer that slides between tabs.
 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
  tone = 'paper',
  look = 'filter',
  size = 'md',
  grow = true,
  caps = true,
  className,
  panel,
}: {
  items: SegItem<T>[];
  value: T;
  onChange: (next: T) => void;
  label: string;
  tone?: 'paper' | 'ink';
  look?: Look;
  size?: 'md' | 'sm';
  grow?: boolean;
  /** the `filter` look's mono capitals; off for labels that keep their own casing, such as brand names */
  caps?: boolean;
  className?: string;
  /**
   * Tabs that show a panel rather than filter a list: each tab is named `tabId(key)` and controls the panel
   * `id`, which names itself by the selected tab (`aria-labelledby`), as the ARIA tabs pattern asks.
   */
  panel?: { id: string; tabId: (key: T) => string };
}) {
  const groupId = useId();
  const { refs, onKeyDown } = useTabKeys(
    items.map((item) => item.key),
    onChange,
  );

  const page = look === 'page';
  // five page tabs and more do not fit one row under 1280 px with their icons: the words stay, the icons wait for room;
  // six beside a workflow's picture fit one row only close-set, their icons waiting until 1600 px (measured in Rubik)
  const crowded = page && items.length > 4;
  const packed = page && items.length > 5;
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        'inline-flex',
        page ? PAGE.bar : cn('gap-1 rounded-full border p-[3px]', tone === 'ink' ? 'border-white/15 bg-white/10' : 'border-ink-150 bg-ink-100'),
        /* a filter row can carry six long labels — wrap rather than overflow the
           card, but never wrap when the control is stretched to a fixed width */
        grow ? 'w-full' : 'flex-wrap',
        className,
      )}
    >
      {items.map((item, i) => {
        const active = item.key === value;
        const itemLook = page
          ? cn(PAGE.item, packed ? undefined : crowded ? 'sm:px-5 xl:px-6' : 'sm:px-6', active ? PAGE.on : PAGE.off)
          : cn(
              'flex items-center justify-center gap-1.5 rounded-full',
              caps ? 'font-mono uppercase tracking-wider' : 'font-medium',
              caps
                ? size === 'md'
                  ? 'px-3 py-[6px] text-mono'
                  : 'px-2 py-[5px] text-mono-sm'
                : size === 'md'
                  ? 'px-3.5 py-[6px] text-sm'
                  : 'px-2.5 py-[5px] text-xs',
              active ? 'font-semibold text-ink-900' : tone === 'ink' ? 'text-white/60 hover:text-white' : 'text-ink-600 hover:text-ink-900',
            );
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={panel?.tabId(item.key)}
            aria-controls={panel?.id}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => onKeyDown(e, i)}
            onClick={() => onChange(item.key)}
            className={cn('relative isolate transition-colors duration-150 ease-brand', itemLook, grow && 'flex-1')}
          >
            {active ? (
              <motion.span
                layoutId={`seg-${groupId}`}
                transition={T.med}
                className={cn('absolute inset-0 -z-10', page ? PAGE.pill : cn('rounded-full', tone === 'ink' ? 'bg-white' : 'bg-white shadow-hair'))}
              />
            ) : null}
            {page && item.icon ? <Icon name={item.icon} size={17} className={cn('shrink-0', packed ? 'hidden min-[1600px]:block' : crowded && 'hidden xl:block')} /> : null}
            {item.mark ? (
              <span aria-hidden className="grid shrink-0 place-items-center">
                {item.mark}
              </span>
            ) : null}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
