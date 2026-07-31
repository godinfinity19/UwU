'use client';

import { motion } from 'framer-motion';
import { useMemo, useState, type DragEvent } from 'react';

import { cn } from '@/lib/cn';
import { clock, dayKeyIn, weekdayLabels } from '@/lib/format';
import { T } from '@/lib/motion';
import { nowInstant, TZ } from '@/lib/now';
import { usePrefs, useLabels } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { type Platform } from '@/lib/types';
import type { CalendarEntry } from '@/lib/studio/derive';
import { Icon } from '@/components/ui/Icon';

/**
 * The time grid — one component behind both the month and the week view.
 *
 * The week in Egypt starts on Saturday, so the columns do too. Getting this
 * wrong is not cosmetic: a calendar whose weekend sits in the middle is one the
 * reader has to translate every time they look at it.
 *
 * Dragging is an enhancement, never the only route. Every entry is also a
 * button that opens its detail, where the date can be changed by typing — a
 * scheduling tool that can only be operated by mouse is a scheduling tool half
 * the team cannot use.
 */

export type CalendarView = 'month' | 'week';

/** the visible grid always starts on the Saturday on or before the 1st */
function gridStart(monthAnchor: Date): Date {
  const first = new Date(Date.UTC(monthAnchor.getUTCFullYear(), monthAnchor.getUTCMonth(), 1, 12));
  const dow = first.getUTCDay(); // 0 = Sunday
  const backTo = (dow + 1) % 7; // days since the previous Saturday
  return new Date(first.getTime() - backTo * 86_400_000);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

function dayNumber(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { day: 'numeric', timeZone: TZ }).format(d);
}

export function Calendar({
  view,
  anchor,
  entries,
  platformFilter,
  onReschedule,
  onOpen,
}: {
  view: CalendarView;
  /** any date inside the month (or week) being shown */
  anchor: Date;
  entries: Map<string, CalendarEntry[]>;
  platformFilter: Platform[];
  onReschedule: (postId: string, dayKey: string) => void;
  onOpen: (entry: CalendarEntry) => void;
}) {
  const { locale } = usePrefs();
  const L = useLabels();
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const labels = useMemo(() => weekdayLabels(locale), [locale]);
  const todayKey = dayKeyIn(nowInstant());
  const anchorMonth = anchor.getUTCMonth();

  const days = useMemo(() => {
    if (view === 'week') {
      const dow = anchor.getUTCDay();
      const start = addDays(anchor, -((dow + 1) % 7));
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const start = gridStart(anchor);
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [view, anchor]);

  const visible = (list: CalendarEntry[]) =>
    platformFilter.length === 0 ? list : list.filter((e) => platformFilter.includes(e.post.platform));

  const drop = (e: DragEvent<HTMLDivElement>, dayKey: string) => {
    e.preventDefault();
    const postId = e.dataTransfer.getData('text/plain');
    setDragOver(null);
    setDragging(null);
    if (postId) onReschedule(postId, dayKey);
  };

  return (
    <div className="overflow-hidden rounded-card border border-ink-150 bg-white">
      <div className="grid grid-cols-7 border-b border-ink-150 bg-ink-50">
        {labels.map((l) => (
          <div key={l} className="px-3 py-[9px] text-center">
            <span className="eyebrow">{l}</span>
          </div>
        ))}
      </div>

      <div className={cn('grid grid-cols-7', view === 'week' && 'min-h-[420px]')}>
        {days.map((day) => {
          const key = dayKeyIn(day);
          const list = visible(entries.get(key) ?? []);
          const outside = view === 'month' && day.getUTCMonth() !== anchorMonth;
          const isToday = key === todayKey;
          const cap = view === 'week' ? 12 : 3;

          return (
            <div
              key={key}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(key);
              }}
              onDragLeave={() => setDragOver((k) => (k === key ? null : k))}
              onDrop={(e) => drop(e, key)}
              className={cn(
                'relative flex flex-col gap-[5px] border-b border-e border-ink-150 p-2 transition-colors duration-150 ease-brand',
                view === 'week' ? 'min-h-[420px]' : 'min-h-[106px]',
                outside && 'bg-ink-50/50',
                dragOver === key && 'bg-brand-50 ring-1 ring-inset ring-brand-300',
              )}
            >
              <div className="mb-[2px] flex items-center justify-between">
                <span
                  className={cn(
                    'grid h-[22px] min-w-[22px] place-items-center rounded-full px-[6px] font-mono text-mono-lg tabular-nums',
                    isToday ? 'bg-ink-900 font-semibold text-white' : outside ? 'text-ink-300' : 'text-ink-500',
                  )}
                >
                  {dayNumber(day)}
                </span>
                {list.length > cap ? (
                  <span className="font-mono text-mono-sm text-ink-400 tabular-nums">{list.length}</span>
                ) : null}
              </div>

              {list.slice(0, cap).map((entry) => (
                <Chip
                  key={entry.post.id}
                  entry={entry}
                  dragging={dragging === entry.post.id}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', entry.post.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragging(entry.post.id);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onClick={() => onOpen(entry)}
                />
              ))}

              {list.length > cap ? (
                <span className="ps-1 text-mono-sm font-mono text-ink-500">+{list.length - cap} أخرى</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Chip({
  entry,
  dragging,
  onDragStart,
  onDragEnd,
  onClick,
}: {
  entry: CalendarEntry;
  dragging: boolean;
  onDragStart: (e: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
  onClick: () => void;
}) {
  const { locale } = usePrefs();
  const L = useLabels();
  const { post, clip, overdue } = entry;
  const at = post.scheduledAt ?? post.publishedAt;
  const done = post.status === 'published';

  /* A plain <button>, not motion.button: framer-motion owns `onDragStart` /
     `onDragEnd` for its own gesture system, and the native HTML5 drag handlers
     collide with it. Native drag is the right tool here — it gives the browser's
     own drag image and drop targets for free — so the element stays plain and
     the animation budget goes elsewhere. */
  return (
    <button
      type="button"
      draggable={!done}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      title={`${L.platform(post.platform)} · ${clip?.caption ?? ''}`}
      className={cn(
        'group/chip flex w-full items-center gap-[6px] rounded-sm border px-[6px] py-[4px] text-start transition-[border-color,background-color,transform] duration-150 ease-brand',
        dragging && 'opacity-40',
        overdue
          ? 'border-critical-line bg-critical-wash hover:border-critical-ink/40'
          : done
            ? 'border-ink-150 bg-ink-50 hover:border-ink-200'
            : 'border-ink-150 bg-white hover:-translate-y-px hover:border-ink-300 hover:shadow-hair',
      )}
    >
      <span aria-hidden className={cn('h-[7px] w-[7px] shrink-0 rounded-full', platformBg(post.platform))} />
      {at ? (
        <span className="ltr-num shrink-0 font-mono text-mono-sm text-ink-500 tabular-nums">{clock(at, locale)}</span>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-[10.5px] leading-tight text-ink-700">
        {clip?.caption ?? 'مقطع'}
      </span>
      {overdue ? <Icon name="alert" size={11} className="shrink-0 text-critical-ink" /> : null}
      {done ? <Icon name="check" size={11} strokeWidth={2} className="shrink-0 text-ink-400" /> : null}
    </button>
  );
}
