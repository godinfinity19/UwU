'use client';

import type { OutlineBranch, OutlineEntry, WorkflowOutline } from '@/lib/engines/outline';
import type { EngineWay, EngineWorkflowStep } from '@/lib/engines/port';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * A workflow drawn as the list `outlineOf` makes of it: numbered steps on a
 * thin line, forks indented beside a rule with their way named ("If false",
 * "If it fails", "Path 2"), and a jump where a run reaches a step already shown.
 *
 * Only what the engine's own definition says is drawn — names, types, links.
 * Every name is the builder's text in their language, so each sits in a `<bdi>`.
 */

type StepEntry = Extract<OutlineEntry, { kind: 'step' }>;
type JumpEntry = Extract<OutlineEntry, { kind: 'jump' }>;

const WAY_KEYS: Record<Exclude<EngineWay['kind'], 'route'>, MessageKey> = {
  yes: 'wf.view.way.yes',
  no: 'wf.view.way.no',
  ok: 'wf.view.way.ok',
  error: 'wf.view.way.error',
  each: 'wf.view.way.each',
  done: 'wf.view.way.done',
};

/** Letters and digits only, lower case — so "HTTP Request1" and "HTTP Request" read as one name. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/\d+$/, '');
}

export function WorkflowMap({ outline }: { outline: WorkflowOutline }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-5">
      {outline.lanes.map((lane, index) => {
        const first = lane[0];
        const starts = first?.kind === 'step' && first.step.starts;
        return (
          <div key={first?.kind === 'step' ? first.step.id : `lane-${index}`}>
            {/* A second way in, or steps nothing leads to — said, so they do not read as a continuation. */}
            {index > 0 ? <p className="eyebrow mb-2">{t(starts ? 'wf.view.lane.start' : 'wf.view.lane.loose')}</p> : null}
            <Lane entries={lane} />
          </div>
        );
      })}
    </div>
  );
}

function Lane({ entries }: { entries: readonly OutlineEntry[] }) {
  return (
    <ol className="flex flex-col">
      {entries.map((entry, index) => (
        <li key={entryKey(entry, index)}>
          {index > 0 ? <span aria-hidden="true" className="ms-6 block h-3 w-px bg-ink-200" /> : null}
          {entry.kind === 'step' ? <Step entry={entry} /> : entry.kind === 'jump' ? <Jump entry={entry} /> : <Fork branches={entry.branches} />}
        </li>
      ))}
    </ol>
  );
}

function entryKey(entry: OutlineEntry, index: number): string {
  if (entry.kind === 'step') return `step-${entry.step.id}`;
  if (entry.kind === 'jump') return `jump-${entry.to.step.id}-${index}`;
  return `fork-${index}`;
}

function Condition({ condition }: { condition: string | null }) {
  const t = useT();
  if (condition === null) return null;
  return (
    <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
      <Icon name="filter" size={12} className="shrink-0" />
      {condition === '' ? (
        t('wf.view.whenUnnamed')
      ) : (
        <>
          <span>{t('wf.view.when')}</span>
          <bdi className="font-medium text-ink-800">{condition}</bdi>
        </>
      )}
    </p>
  );
}

function Step({ entry }: { entry: StepEntry }) {
  const t = useT();
  const { step, number, parts, condition } = entry;
  const showType = plain(step.type) !== plain(step.name);
  return (
    <>
      <Condition condition={condition} />
      <div className={cn('glass-tile flex items-start gap-3 rounded-in px-3 py-2.5', step.disabled && 'border-dashed')}>
        <span
          aria-hidden="true"
          className="mt-px inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-ink-150 bg-white/80 font-mono text-mono-lg text-ink-600 tabular-nums"
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-body font-medium text-ink-900">
            <span className="sr-only">{t('wf.view.stepNumber', { number })} </span>
            <bdi>{step.name}</bdi>
          </p>
          {showType ? (
            <p className="mt-0.5 break-words text-xs text-ink-600">
              <bdi>{step.type}</bdi>
            </p>
          ) : null}
          {parts.length > 0 ? <Parts parts={parts} /> : null}
        </div>
        {step.starts || step.disabled ? (
          <div className="flex shrink-0 flex-col items-end gap-1">
            {step.starts ? (
              <StatusPill tone="info" icon="zap">
                {t('wf.view.starts')}
              </StatusPill>
            ) : null}
            {step.disabled ? (
              <StatusPill tone="muted" icon={false}>
                {t('wf.view.disabled')}
              </StatusPill>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

function Parts({ parts }: { parts: readonly EngineWorkflowStep[] }) {
  const t = useT();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-ink-600">{t('wf.view.uses')}</span>
      <ul className="flex flex-wrap gap-1.5">
        {parts.map((part) => (
          <li key={part.id} className="chip text-ink-700">
            <bdi>{part.name}</bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Jump({ entry }: { entry: JumpEntry }) {
  const t = useT();
  return (
    <>
      <Condition condition={entry.condition} />
      <p className="flex flex-wrap items-center gap-1.5 ps-3 text-xs text-ink-600">
        <Icon name={entry.back ? 'refresh' : 'arrow-right'} size={12} className={cn('shrink-0', !entry.back && 'rtl:rotate-180')} />
        <span>{t(entry.back ? 'wf.view.jumpBack' : 'wf.view.jump', { number: entry.to.number })}</span>
        <bdi className="font-medium text-ink-800">{entry.to.step.name}</bdi>
      </p>
    </>
  );
}

function wayLabel(t: ReturnType<typeof useT>, branch: OutlineBranch): string {
  const way = branch.way;
  if (way === null) return t('wf.view.way.route', { number: branch.position });
  if (way.kind === 'route') return t('wf.view.way.route', { number: way.number });
  return t(WAY_KEYS[way.kind]);
}

function Fork({ branches }: { branches: readonly OutlineBranch[] }) {
  const t = useT();
  return (
    <ul className="ms-3 flex flex-col gap-4 border-s border-ink-200 ps-3 pt-1">
      {branches.map((branch) => (
        <li key={branch.position}>
          <p className="eyebrow mb-1.5 flex items-center gap-1.5">
            <Icon name="branch" size={12} className="shrink-0" />
            {wayLabel(t, branch)}
          </p>
          <Lane entries={branch.entries} />
        </li>
      ))}
    </ul>
  );
}
