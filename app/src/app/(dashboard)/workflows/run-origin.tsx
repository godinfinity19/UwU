'use client';

import { cn } from '@/lib/cn';
import type { EngineId } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import type { RunStatus } from '@/lib/workspace/types';
import { RUN_TONE } from '@/components/runs/run-tone';
import { EngineMark } from '@/components/ui/EngineMark';
import type { Tone } from '@/components/ui/Pill';

/**
 * ── What made a run, and how it stands, without a badge (ADR-148) ────────────
 *
 * The owner's word of 2026-12-04: a run is told by the engine's own logo and the workflow's name ("Long to Shorts",
 * "StoryX"), never by the label a person typed for the connection, and how it stands is a dot and a word, never a
 * pill. Shared by a video's card in History and its details window, so the two say the same thing.
 */

/** A run's workflow by its name: StoryX for a stories run (ADR-141), Long to Shorts for every other. */
export function RunOrigin({ engine, format, className }: { engine: EngineId | null; format: RunFormat; className?: string }) {
  const t = useT();
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 font-medium text-ink-900', className)}>
      {engine ? <EngineMark id={engine} size={14} /> : null}
      <span className="truncate">{t(format === 'stories' ? 'lts.mode.storyx' : 'tpl.content-repost.name')}</span>
    </span>
  );
}

const DOT: Record<Tone, string> = {
  ok: 'bg-success-lift',
  bad: 'bg-critical-lift',
  warn: 'bg-warning-lift',
  info: 'bg-info-lift',
  neutral: 'bg-ink-400',
  muted: 'bg-ink-300',
};

/**
 * How a run stands: the state's dot, breathing while it works, beside its word, so it never rests on colour alone.
 * `word` says more than the status does, when something does (`statusKey`); a run waiting for its file does not breathe.
 */
export function RunState({ status, word, className }: { status: RunStatus; word?: MessageKey; className?: string }) {
  const t = useT();
  const tone = RUN_TONE[status];
  const isWorking = status === 'running' && word !== 'runs.status.waitingFile';
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-medium text-ink-900', className)}>
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[tone], isWorking && 'motion-safe:animate-pulse')} />
      {t(word ?? `runs.status.${status}`)}
    </span>
  );
}
