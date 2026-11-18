'use client';

import { useMemo } from 'react';

import { tagOf } from '@/lib/i18n';
import { usePrefs, useT } from '@/lib/prefs';
import { SCHEDULE_WINDOW } from '@/lib/publishing/options/limits';
import { WheelPicker, type WheelColumn } from '@/components/ui/WheelPicker';

import { HOURS, MINUTES, localOf, partsOf, scheduleDays, type Period, type WheelParts } from './schedule-wheel-model';

/** A day as its reader says it: today, tomorrow, then its weekday, day and month in the page's language. */
function dayLabel(day: string, index: number, today: string, tomorrow: string, format: Intl.DateTimeFormat): string {
  if (index === 0) return today;
  if (index === 1) return tomorrow;
  return format.format(new Date(`${day}T12:00`));
}

/** The words this language uses for the two halves of the day ("AM" and "PM", «ص» and «م»). */
function periodLabels(tag: string): Record<Period, string> {
  const format = new Intl.DateTimeFormat(tag, { hour: 'numeric', hour12: true });
  const word = (hour: number): string =>
    format.formatToParts(new Date(2026, 0, 1, hour)).find((part) => part.type === 'dayPeriod')?.value ?? (hour < 12 ? 'AM' : 'PM');
  return { am: word(9), pm: word(21) };
}

/**
 * The time a clip goes out, on four wheels (Kokonut UI's Wheel Picker, the owner's word of 2026-11-18, ADR-124): the
 * date, from today to the window's last day; the hour; the minute in fives; and the half of the day, every label in the
 * page's language and numerals. The draft keeps the time as before (`schedule-wheel-model.ts`).
 */
export function ScheduleWheel({
  local,
  fallback,
  nowMs,
  labelledBy,
  describedBy,
  onChange,
}: {
  local: string;
  fallback: string;
  nowMs: number;
  labelledBy: string;
  describedBy: string;
  onChange: (local: string) => void;
}) {
  const t = useT();
  const { locale } = usePrefs();
  const parts = partsOf(local) ?? partsOf(fallback);
  const columns = useMemo((): WheelColumn[] => {
    const tag = tagOf(locale);
    const days = scheduleDays(nowMs, SCHEDULE_WINDOW.maxAheadMs);
    const dayFormat = new Intl.DateTimeFormat(tag, { weekday: 'short', day: 'numeric', month: 'short' });
    const number = new Intl.NumberFormat(tag);
    const twoDigits = new Intl.NumberFormat(tag, { minimumIntegerDigits: 2 });
    const periods = periodLabels(tag);
    return [
      {
        id: 'day',
        label: t('pub.when.col.day'),
        className: 'w-36',
        options: days.map((day, index) => ({ value: day, label: dayLabel(day, index, t('pub.when.today'), t('pub.when.tomorrow'), dayFormat) })),
      },
      { id: 'hour', label: t('pub.when.col.hour'), loop: true, className: 'w-14', options: HOURS.map((hour) => ({ value: hour, label: number.format(Number(hour)) })) },
      { id: 'minute', label: t('pub.when.col.minute'), loop: true, className: 'w-14', options: MINUTES.map((minute) => ({ value: minute, label: twoDigits.format(Number(minute)) })) },
      {
        id: 'period',
        label: t('pub.when.col.period'),
        className: 'w-14',
        options: [
          { value: 'am', label: periods.am },
          { value: 'pm', label: periods.pm },
        ],
      },
    ];
  }, [locale, nowMs, t]);

  if (!parts) return null;
  return (
    <WheelPicker
      columns={columns}
      value={parts}
      labelledBy={labelledBy}
      describedBy={describedBy}
      className="max-w-[360px]"
      onValueChange={(next) => {
        const period: Period = next.period === 'pm' ? 'pm' : 'am';
        const chosen: WheelParts = { day: next.day ?? parts.day, hour: next.hour ?? parts.hour, minute: next.minute ?? parts.minute, period };
        onChange(localOf(chosen));
      }}
    />
  );
}
