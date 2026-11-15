'use client';

import { motion } from 'framer-motion';
import { useId, useRef, type KeyboardEvent } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';

export type SegItem<T extends string> = {
  key: T;
  label: string;
  /** rendered as a dashed outline + a hint that clicking repairs instead of filters */
  disabledReason?: string;
};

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
  size = 'md',
  grow = true,
  className,
  panel,
}: {
  items: SegItem<T>[];
  value: T;
  onChange: (next: T) => void;
  label: string;
  tone?: 'paper' | 'ink';
  size?: 'md' | 'sm';
  grow?: boolean;
  className?: string;
  /**
   * Tabs that show a panel rather than filter a list: each tab is named `tabId(key)` and controls the panel
   * `id`, which names itself by the selected tab (`aria-labelledby`), as the ARIA tabs pattern asks.
   */
  panel?: { id: string; tabId: (key: T) => string };
}) {
  const groupId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const { dir: readingDir } = usePrefs();

  const move = (from: number, dir: 1 | -1 | 'home' | 'end') => {
    const n = items.length;
    const next =
      dir === 'home' ? 0 : dir === 'end' ? n - 1 : (from + dir + n) % n;
    const item = items[next];
    if (!item) return;
    onChange(item.key);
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
      ArrowLeft: (-step as 1 | -1),
      ArrowUp: -1,
      Home: 'home',
      End: 'end',
    };
    const dir = map[e.key];
    if (!dir) return;
    e.preventDefault();
    move(i, dir);
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn(
        'inline-flex gap-1 rounded-full border p-[3px]',
        tone === 'ink' ? 'border-white/15 bg-white/10' : 'border-ink-150 bg-ink-100',
        /* a filter row can carry six long labels — wrap rather than overflow the
           card, but never wrap when the control is stretched to a fixed width */
        grow ? 'w-full' : 'flex-wrap',
        className,
      )}
    >
      {items.map((item, i) => {
        const active = item.key === value;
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
            className={cn(
              'relative isolate rounded-full font-mono uppercase tracking-wider transition-colors duration-150 ease-brand',
              size === 'md' ? 'px-3 py-[6px] text-mono' : 'px-2 py-[5px] text-mono-sm',
              grow && 'flex-1',
              active
                ? tone === 'ink'
                  ? 'font-semibold text-ink-900'
                  : 'font-semibold text-ink-900'
                : tone === 'ink'
                  ? 'text-white/60 hover:text-white'
                  : 'text-ink-600 hover:text-ink-900',
            )}
          >
            {active ? (
              <motion.span
                layoutId={`seg-${groupId}`}
                transition={T.med}
                className={cn(
                  'absolute inset-0 -z-10 rounded-full',
                  tone === 'ink' ? 'bg-white' : 'bg-white shadow-hair',
                )}
              />
            ) : null}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
