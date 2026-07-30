'use client';

import { useMemo, useState } from 'react';

import { cn } from '@/lib/cn';
import { weekdayLabels } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { BestTimeView } from '@/lib/studio/derive';

/**
 * Hour × weekday, as a sequential heat map.
 *
 * Design rules this obeys, all of which the usual "best time to post" widget
 * breaks:
 *
 *  · **One hue, light to dark.** Magnitude is a sequential job. A rainbow ramp
 *    invents category boundaries that are not in the data, and it is unreadable
 *    to a large share of colour-blind readers.
 *  · **Quantised to five steps.** A continuous ramp looks precise and reads as
 *    mush; five steps can actually be told apart and compared across the grid.
 *  · **No text inside the cells.** At this density nothing legible fits, and
 *    the brand step is 3.83:1 — under the floor for text. The readout lives in
 *    the hover row and in the direct labels on the ranked slots instead.
 *  · **Empty is not zero.** An hour with no post is drawn as absent, not as a
 *    cold value. Otherwise "we never tried this hour" reads as "this hour is
 *    bad", which is the exact opposite conclusion.
 */

const STEPS = ['bg-brand-50', 'bg-brand-100', 'bg-brand-200', 'bg-brand-300', 'bg-brand-500'] as const;

export function Heatmap({ data, className }: { data: BestTimeView; className?: string }) {
  const { locale } = usePrefs();
  const [hover, setHover] = useState<{ day: number; hour: number } | null>(null);
  const labels = useMemo(() => weekdayLabels(locale), [locale]);

  const bucket = (value: number): number => {
    if (data.max <= 0) return 0;
    const t = value / data.max;
    return Math.min(4, Math.floor(t * 5));
  };

  const topKeys = useMemo(() => new Set(data.top.map((s) => `${s.day}-${s.hour}`)), [data.top]);

  const hovered = hover ? (data.grid[hover.day]?.[hover.hour] ?? null) : null;

  return (
    <figure className={cn('flex flex-col gap-3', className)}>
      {/* the readout — reserved height, so hovering never shifts the grid */}
      <div className="flex h-[22px] items-center gap-2">
        {hover ? (
          <>
            <span className="font-mono text-mono-lg text-ink-900 tabular-nums ltr-num">
              {String(hover.hour).padStart(2, '0')}:00
            </span>
            <span className="text-xs text-ink-600">{labels[hover.day]}</span>
            <span className="text-xs text-ink-400">·</span>
            <span className="text-xs text-ink-600">
              {hovered === null ? 'مفيش منشورات في الساعة دي' : `متوسط تفاعل ${Math.round(hovered)}`}
            </span>
          </>
        ) : (
          <span className="text-xs text-ink-400">مرّر على الشبكة لقراءة أي خانة</span>
        )}
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[560px]">
          {/* hour ruler — every third hour, so the labels never collide */}
          <div className="mb-1 flex gap-[2px] ps-[38px]">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="flex-1 text-center font-mono text-[8px] text-ink-400 tabular-nums">
                {h % 3 === 0 ? String(h).padStart(2, '0') : ''}
              </span>
            ))}
          </div>

          {data.grid.map((row, day) => (
            <div key={day} className="mb-[2px] flex items-center gap-[2px]">
              <span className="w-[36px] shrink-0 pe-1 text-end text-[10px] text-ink-500">{labels[day]}</span>
              {row.map((value, hour) => {
                const empty = value === null;
                const isTop = topKeys.has(`${day}-${hour}`);
                return (
                  <button
                    key={hour}
                    type="button"
                    onMouseEnter={() => setHover({ day, hour })}
                    onFocus={() => setHover({ day, hour })}
                    onMouseLeave={() => setHover(null)}
                    onBlur={() => setHover(null)}
                    aria-label={`${labels[day]} ${String(hour).padStart(2, '0')}:00 — ${
                      empty ? 'مفيش بيانات' : `متوسط ${Math.round(value)}`
                    }`}
                    className={cn(
                      'h-[18px] flex-1 rounded-[3px] transition-transform duration-150 ease-brand hover:scale-[1.35] focus-visible:scale-[1.35]',
                      empty ? 'hatch bg-ink-50' : STEPS[bucket(value)],
                      isTop && 'ring-[1.5px] ring-ink-900 ring-offset-1 ring-offset-white',
                    )}
                  />
                );
              })}
            </div>
          ))}

          {/* the legend carries the "no data" swatch, because absent ≠ low */}
          <div className="mt-3 flex flex-wrap items-center gap-3 ps-[38px]">
            <span className="text-[10px] text-ink-500">أقل</span>
            <div className="flex gap-[2px]">
              {STEPS.map((s) => (
                <span key={s} className={cn('h-[10px] w-[16px] rounded-[2px]', s)} />
              ))}
            </div>
            <span className="text-[10px] text-ink-500">أعلى</span>
            <span className="ms-2 flex items-center gap-[6px]">
              <span className="hatch h-[10px] w-[16px] rounded-[2px] bg-ink-50" />
              <span className="text-[10px] text-ink-500">مفيش منشورات</span>
            </span>
            <span className="flex items-center gap-[6px]">
              <span className="h-[10px] w-[16px] rounded-[2px] bg-brand-300 ring-[1.5px] ring-ink-900" />
              <span className="text-[10px] text-ink-500">ضمن أفضل ٥</span>
            </span>
          </div>
        </div>
      </div>

      {/* the same numbers, reachable without colour and without a pointer */}
      <figcaption className="sr-only">
        <table>
          <caption>متوسط التفاعل حسب اليوم والساعة</caption>
          <tbody>
            {data.grid.map((row, day) => (
              <tr key={day}>
                <th scope="row">{labels[day]}</th>
                {row.map((v, h) => (
                  <td key={h}>
                    {String(h).padStart(2, '0')}:00 — {v === null ? 'لا بيانات' : Math.round(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}
