import 'server-only';

import { z } from 'zod';

import { readFailed } from '@/lib/action-result';
import { reportServerTrouble } from '@/lib/observability/server';

/**
 * What a watch of the journal names, told to a person. A watch is a door of the database that writes down what it names in
 * the statement that names it, so each thing is heard of once: the tracker is told every time and never waits out another
 * server's ten minutes.
 */

/** More than a watch names in one minute; the rest are named in the next. */
const NAMED_MAX = 100;

export type Watch = {
  readonly where: 'ops.agent' | 'ops.order';
  /** The word the tracker files it under. */
  readonly why: string;
  /** What is told, before the names. */
  readonly line: string;
  /** One row, read into the words that name it. */
  readonly row: z.ZodType<string>;
};
type Asked = PromiseLike<{ readonly data: unknown; readonly error: { readonly code?: string; readonly message: string } | null }>;

/** All that one watch names in one line to a person: how many, or null when its answer could not be read. */
export async function tellNamed({ where, why, line, row }: Watch, asked: Asked): Promise<number | null> {
  const { data, error } = await asked;
  if (error) {
    readFailed('ops', `${where} (${why})`, error);
    return null;
  }
  const named = z.array(row).max(NAMED_MAX).safeParse(data);
  if (!named.success) {
    reportServerTrouble(where, `[${where}] ${why}: the database answered what the minute cannot read`, 'error', { why: 'unread' });
    return null;
  }
  if (named.data.length > 0) {
    reportServerTrouble(where, `[${where}] ${line} ${named.data.join(', ')}`, 'error', { why }, { everyTime: true });
  }
  return named.data.length;
}
