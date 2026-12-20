import type { Translator } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';

import type { ProgressPicture, Stage } from './model';

/**
 * A run's progress in words (ADR-098): the stage's name, how long is left, and
 * the one line a row shows. Pure, so both languages are tested without a page.
 */

/**
 * The stages this build can name. A producer may be newer than the page, so a
 * stage it does not know is still counted and drawn, only without a name. A
 * Map, because a name from outside must never be looked up on an object: that
 * reads its prototype (ISSUES `BUG-6`).
 */
const STAGE_NAMES: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['tools', 'stage.tools'],
  ['space', 'stage.space'],
  ['encode', 'stage.encode'],
  ['decode', 'stage.decode'],
  ['save', 'stage.save'],
  ['fetch-info', 'stage.fetch-info'],
  // a run on its owner's own file (ADR-173)
  ['receive', 'stage.receive'],
  ['hear', 'stage.hear'],
  ['pick', 'stage.pick'],
  ['fetch', 'stage.fetch'],
  ['words', 'stage.words'],
  ['frame', 'stage.frame'],
  ['render', 'stage.render'],
  ['inspect', 'stage.inspect'],
  ['store', 'stage.store'],
  // a burn of a stories run's hook lines (`kinds/hooks.py`, ADR-141 #3)
  ['burn', 'stage.burn'],
]);

/** Whether a stage has a name here: what the contract test asks of every stage a producer may report. */
export function isNamedStage(id: string): boolean {
  return STAGE_NAMES.has(id);
}

/** The stage's name, with which item it is on when it works through several; null for a stage this build cannot name. */
export function stageName(t: Translator, stage: Stage | null): string | null {
  const key = stage ? STAGE_NAMES.get(stage.id) : undefined;
  if (!stage || !key) return null;
  const name = t(key);
  return stage.n !== undefined && stage.of !== undefined ? t('runs.progress.item', { stage: name, n: stage.n, of: stage.of }) : name;
}

const MINUTE = 60;
/** Past this many minutes the time left is said in hours. */
const HOURS_FROM_MINUTES = 90;

/** The time left, rounded up to the minute so it never reads zero while work remains; null when it cannot be told. */
export function timeLeft(t: Translator, seconds: number | null): string | null {
  if (seconds === null) return null;
  if (seconds < MINUTE) return t('runs.progress.left.soon');
  const minutes = Math.ceil(seconds / MINUTE);
  if (minutes <= HOURS_FROM_MINUTES) return t('runs.progress.left.minutes', { n: minutes });
  return t('runs.progress.left.hours', { n: Math.round(minutes / MINUTE) });
}

/** What a row says under its bar, in reading order: where the run is, what it is doing, how long is left. */
export function progressWords(t: Translator, picture: ProgressPicture): string[] {
  if (picture.phase === 'queued') return [t('runs.progress.queued')];
  const where = picture.position > 0 ? t('runs.progress.stage', { n: picture.position, of: picture.count }) : null;
  const left = picture.phase === 'quiet' ? t('runs.progress.quiet') : timeLeft(t, picture.secondsLeft);
  return [where, stageName(t, picture.stage), left].filter((part): part is string => part !== null);
}

/** Where a failed run stopped; empty when its progress names no failed stage. */
export function stoppedWords(t: Translator, picture: ProgressPicture): string[] {
  if (picture.phase !== 'failed' || picture.position === 0) return [];
  const where = t('runs.progress.stopped', { n: picture.position, of: picture.count });
  return [where, stageName(t, picture.stage)].filter((part): part is string => part !== null);
}
