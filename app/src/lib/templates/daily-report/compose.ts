import { translatorFor } from '@/lib/i18n';

import { spanOf } from './calendar';
import { SUMMARY_FIELDS, type ReportRow, type ReportSettings } from './settings';

/** A report as it is delivered: a plain text file. */
export type Report = { readonly name: string; readonly text: string };

export type ReportInput = {
  /** the day it covers, `YYYY-MM-DD` */
  readonly day: string;
  readonly settings: Pick<ReportSettings, 'timeZone' | 'fields' | 'locale'>;
  readonly rows: readonly ReportRow[];
};

/**
 * The report of one day, the same bytes for the same rows and settings: it reads no clock, and writes the day and the
 * counts as they are, so what was delivered can be made again and compared.
 */
export function composeReport({ day, settings, rows }: ReportInput): Report {
  const { from, until } = spanOf(day, settings.timeZone);
  const counted = rows.filter((row) => row.at >= from && row.at < until);
  const say = translatorFor(settings.locale);
  const lines = SUMMARY_FIELDS.filter((field) => settings.fields.includes(field)).map((field) =>
    say(`report.daily.${field}`, { n: counted.reduce((sum, row) => sum + row[field], 0) }),
  );
  const heading = [say('report.daily.title'), say('report.daily.day', { day, zone: settings.timeZone }), ''];
  const body = counted.length > 0 ? lines : [say('report.daily.empty')];
  return { name: `daily-report-${day}.txt`, text: `${[...heading, ...body].join('\n')}\n` };
}
