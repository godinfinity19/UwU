'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useRef, useState, type KeyboardEvent } from 'react';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Glint } from '@/components/motion/Glint';
import { useReduce } from '@/components/motion/reduce';
import { EngineMark } from '@/components/ui/EngineMark';
import { Icon } from '@/components/ui/Icon';

import { EXAMPLE_IDS, siteCopy, type ExampleBusiness, type ExampleId } from './content';

/**
 * What the platform does for a business, shown on an invented one (ADR-084):
 * three sentences the owner wrote on one side, the three workflows that run
 * because of them on the other, and the runs coming in. Three businesses behind
 * tabs, because the product is not for one trade.
 *
 * It replaces the hero's console, which showed one bakery and never said it was
 * an example. This one says so in its first line, and its numbers are labelled
 * illustrative. It is real content, not decoration: a screen reader gets the
 * tabs and the lists.
 */
export function ExampleWorkspace({ className }: { className?: string }) {
  const { locale, dir } = usePrefs();
  const copy = siteCopy(locale).example;
  const reduce = useReduce();
  const base = useSteadyId();
  const [current, setCurrent] = useState<ExampleId>('store');
  const tabs = useRef(new Map<ExampleId, HTMLButtonElement>());

  const choose = (id: ExampleId, focus: boolean): void => {
    setCurrent(id);
    if (focus) tabs.current.get(id)?.focus();
  };

  /** Arrows move along the tabs in reading order — so they flip in Arabic — and Home and End jump. */
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const at = EXAMPLE_IDS.indexOf(current);
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const next =
      event.key === forward ? (at + 1) % EXAMPLE_IDS.length
      : event.key === back ? (at - 1 + EXAMPLE_IDS.length) % EXAMPLE_IDS.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? EXAMPLE_IDS.length - 1
      : -1;
    const id = EXAMPLE_IDS[next];
    if (id === undefined) return;
    event.preventDefault();
    choose(id, true);
  };

  const business = copy.businesses[current];

  return (
    <div className={cn('card relative isolate overflow-hidden p-0 shadow-card', className)}>
      <Glint />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.06] px-4 py-3 sm:px-5">
        <p className="inline-flex items-center gap-2 text-xs font-semibold text-ink-700">
          <span className="rounded-full bg-ink-900 px-2 py-[3px] font-mono text-mono-sm uppercase text-white ltr:tracking-wide">{copy.label}</span>
          <span className="text-ink-600">{copy.note}</span>
        </p>
        <div role="tablist" aria-label={copy.tabs} onKeyDown={onKey} className="glass-tile inline-flex rounded-full p-[3px]">
          {EXAMPLE_IDS.map((id) => {
            const selected = id === current;
            return (
              <button
                key={id}
                ref={(node) => {
                  if (node) tabs.current.set(id, node);
                  else tabs.current.delete(id);
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${id}`}
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(id, false)}
                className={cn(
                  'h-[30px] rounded-full px-3 text-xs font-semibold transition-colors duration-150 ease-brand',
                  selected ? 'bg-ink-900 text-white' : 'text-ink-600 hover:bg-white/60 hover:text-ink-900',
                )}
              >
                {copy.businesses[id].tab}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${current}`} tabIndex={0} className="relative p-4 outline-offset-[-2px] sm:p-5">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={current}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.26, ease: EASE }}
          >
            <Business business={business} />
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="grid gap-2 border-t border-ink-900/[0.06] px-4 py-3.5 text-body sm:grid-cols-2 sm:gap-6 sm:px-5">
        <p className="flex items-start gap-2.5 text-ink-700">
          <Icon name="user" size={15} className="mt-[3px] shrink-0 text-ink-600" />
          {copy.you}
        </p>
        <p className="flex items-start gap-2.5 font-semibold text-ink-900">
          <Icon name="sparkles" size={15} className="mt-[3px] shrink-0 text-brand-600" />
          {copy.we}
        </p>
      </div>
    </div>
  );
}

function Business({ business }: { business: ExampleBusiness }) {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).example;
  const most = Math.max(...business.flows.map((flow) => flow.today), 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-tile font-semibold text-ink-900">{business.name}</h3>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-success-line bg-success-wash px-2.5 py-[3px] text-xs font-semibold text-success-ink">
          <Icon name="check" size={11} strokeWidth={2.5} />
          {copy.healthy}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.92fr)_auto_minmax(0,1.08fr)] lg:items-start">
        <div>
          <p className="eyebrow">{copy.asked}</p>
          <ul className="mt-2.5 flex flex-col gap-2">
            {business.asks.map((ask) => (
              <li key={ask} className="glass-tile rounded-card rounded-ss-md px-3.5 py-2.5 text-body leading-snug text-ink-800">
                {ask}
              </li>
            ))}
          </ul>
        </div>

        <span aria-hidden className="hidden h-full items-center justify-center pt-8 text-ink-400 lg:flex">
          <Icon name="arrow-right" size={18} className="rtl:-scale-x-100" />
        </span>

        <div>
          <p className="eyebrow">{copy.running}</p>
          <ul className="mt-2.5 flex flex-col gap-2">
            {business.flows.map((flow) => (
              <li key={flow.name} className="glass-tile flex items-center gap-3 rounded-in px-3 py-2.5">
                <EngineMark id={flow.engine} size={26} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-semibold text-ink-900">{flow.name}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="h-[4px] flex-1 overflow-hidden rounded-full bg-ink-900/[0.06]">
                      <span className="bg-brand-mark block h-full rounded-full" style={{ width: `${Math.max(6, (flow.today / most) * 100)}%` }} />
                    </span>
                    <span className="shrink-0 text-xs text-ink-600">
                      <bdi>{ENGINE_REGISTRY[flow.engine].name}</bdi>
                    </span>
                  </div>
                </div>
                <span className="shrink-0 text-end">
                  <span className="tnum block text-stat font-semibold text-ink-900">{flow.today}</span>
                  <span className="block text-xs text-ink-600">{copy.today}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <p className="eyebrow">{copy.recent}</p>
        <ul className="mt-1.5 flex flex-col">
          {business.runs.map((run, i) => {
            const flow = business.flows[run.flow];
            return (
              <li key={`${run.flow}-${i}`} className="rule-dotted flex items-center gap-2.5 py-[7px]">
                <span
                  aria-hidden
                  className={cn('h-2 w-2 shrink-0 rounded-full', run.status === 'running' ? 'bg-brand-500 ring-4 ring-brand-500/15' : 'bg-success-ink')}
                />
                <span className="min-w-0 flex-1 truncate text-sm text-ink-800">{flow?.name}</span>
                <span className="font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">{t(`runs.status.${run.status}`)}</span>
                <span className="tnum w-[84px] shrink-0 text-end text-xs text-ink-600">{run.when}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
