'use client';

import { motion } from 'framer-motion';
import { Fragment } from 'react';

import { cn } from '@/lib/cn';
import { sentencesOf } from '@/lib/text';
import { HERO_LEAD, HERO_SPARK_LEAD, T, heroChild, heroChildFlat, heroParent } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { ButtonLink } from '@/components/ui/Button';
import { EngineMark } from '@/components/ui/EngineMark';
import { Icon, Logomark, type IconName } from '@/components/ui/Icon';

import { CONTAINER } from './Section';
import { SITE_ENGINES, SITE_URLS, siteCopy, type ConsoleRow } from './content';

const PROOF_ICONS = ['key', 'activity', 'lock'] as const satisfies readonly IconName[];

/**
 * A line of short sentences that breaks only between them: each sentence is
 * one unbreakable box, so a tablet reads "Install a workflow." / "Watch it
 * run." instead of leaving "it run." alone. The longest is ~19 characters, which
 * fits the smallest hero size (28px) on a 320px phone.
 */
function Sentences({ text }: { text: string }) {
  return sentencesOf(text).map((sentence, index) => (
    <Fragment key={sentence}>
      {index > 0 ? ' ' : null}
      <span className="inline-block">{sentence}</span>
    </Fragment>
  ));
}

/**
 * The hero animates on MOUNT — the one block on the site that does — because it
 * is on screen when the page arrives, and a scroll observer would either fire on
 * the first frame or, on a short viewport, never. Copy, actions and the console
 * share `lib/motion`'s hero clock so they read as one arrival, not four effects.
 */
export function SiteHero() {
  const { locale } = usePrefs();
  const copy = siteCopy(locale);
  const reduce = useReduce();
  const child = reduce ? heroChildFlat : heroChild;

  return (
    <section className="relative pb-6 pt-12 lg:pb-8 lg:pt-20">
      <div className={cn(CONTAINER, 'grid items-center gap-12 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-10')}>
        <motion.div variants={heroParent} initial="hidden" animate="shown" custom={HERO_LEAD} className="max-w-[58ch]">
          <motion.p variants={child} className="chip ps-2.5">
            <span className="relative grid h-2 w-2 place-items-center">
              <span className="absolute inset-0 rounded-full bg-success-lift motion-safe:animate-pulse-ring" />
              <span className="relative h-2 w-2 rounded-full bg-success-ink" />
            </span>
            {copy.hero.eyebrow}
          </motion.p>

          <motion.h1 variants={child} className="mt-5 text-balance text-site-hero font-semibold text-ink-900">
            <Sentences text={copy.hero.title[0]} />
            <br />
            <span className="text-ink-500">
              <Sentences text={copy.hero.title[1]} />
            </span>
          </motion.h1>

          <motion.p variants={child} className="mt-6 max-w-[54ch] text-pretty text-site-lede text-ink-600">
            {copy.hero.lede}
          </motion.p>

          <motion.div variants={child} className="mt-8 flex flex-wrap items-center gap-3">
            <ButtonLink href={SITE_URLS.signup} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {copy.startFree}
            </ButtonLink>
            <ButtonLink href="/#how" variant="outline">
              {copy.seeHow}
            </ButtonLink>
          </motion.div>

          <motion.ul variants={child} className="mt-8 flex flex-wrap gap-x-5 gap-y-2">
            {copy.hero.proof.map((line, i) => (
              <li key={line} className="flex items-center gap-2 text-xs font-medium text-ink-600">
                <Icon name={PROOF_ICONS[i] ?? 'check'} size={13} className="text-brand-600" />
                {line}
              </li>
            ))}
          </motion.ul>
        </motion.div>

        <BrokerConsole />
      </div>
    </section>
  );
}

const STATUS_DOT: Record<ConsoleRow['status'], string> = {
  succeeded: 'bg-success-ink',
  failed: 'bg-critical-ink',
  running: 'bg-brand-500',
};

const SETUP_KEYS = ['ov.setup.engine', 'ov.setup.workflow', 'ov.setup.run'] as const;

/**
 * The product, drawn with the product's own atoms — the same marks, words and
 * glass the dashboard uses — rather than a screenshot that goes stale the week
 * after it is taken. Every row is a fixture; nothing here is live, so the whole
 * thing is hidden from assistive tech rather than read out as if it were.
 */
function BrokerConsole() {
  const { locale } = usePrefs();
  const t = useT();
  const reduce = useReduce();
  const c = siteCopy(locale).console;

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...T.enter, delay: HERO_LEAD + 0.1 }}
      className="relative mx-auto w-full max-w-[560px] lg:max-w-none"
      aria-hidden
    >
      <div className="card overflow-hidden p-0 shadow-card">
        <div className="flex h-[46px] items-center gap-2.5 border-b border-ink-900/[0.06] px-4">
          <Logomark size={22} />
          <span className="truncate text-sm font-semibold text-ink-800">{c.org}</span>
          <span className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-success-line bg-success-wash px-2 py-[3px] font-mono text-mono-sm font-semibold uppercase tracking-wide text-success-ink">
            <Icon name="check" size={10} strokeWidth={2.5} />
            {t('eng.status.connected')}
          </span>
        </div>

        <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] sm:p-4">
          <div className="glass-tile rounded-xl p-3">
            <p className="eyebrow">{t('ov.engines.title')}</p>
            <ul className="mt-2.5 flex flex-col gap-0.5">
              {SITE_ENGINES.map((e) => (
                <li key={e.id} className="flex items-center gap-2.5 px-1 py-1.5">
                  <EngineMark id={e.id} size={26} muted={e.state === 'soon'} />
                  <span className={cn('text-sm font-semibold', e.state === 'built' ? 'text-ink-900' : 'text-ink-500')}>
                    <bdi>{e.name}</bdi>
                  </span>
                  {e.state === 'built' ? (
                    <span className="ms-auto h-2 w-2 rounded-full bg-success-ink" />
                  ) : (
                    <Icon name="lock" size={11} className="ms-auto text-ink-400" />
                  )}
                </li>
              ))}
            </ul>
          </div>

          <div className="glass-tile rounded-xl p-3">
            <p className="eyebrow">{t('ov.runs.title')}</p>
            <ul className="mt-2.5 flex flex-col">
              {c.rows.map((row) => (
                <li key={row.template} className="rule-dotted flex items-center gap-2.5 py-[7px]">
                  <span className="relative grid h-2.5 w-2.5 shrink-0 place-items-center">
                    {row.status === 'running' ? (
                      <span className="absolute inset-0 rounded-full bg-brand-500 motion-safe:animate-pulse-ring" />
                    ) : null}
                    <span className={cn('relative h-2 w-2 rounded-full', STATUS_DOT[row.status])} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-800">{t(`tpl.${row.template}.name`)}</span>
                  <span className="hidden font-mono text-mono-sm uppercase tracking-wide text-ink-500 xl:inline">
                    {t(`runs.status.${row.status}`)}
                  </span>
                  <span className="tnum shrink-0 text-xs text-ink-500">{row.when}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="glass-tile rounded-xl p-3 sm:col-span-2">
            <div className="flex items-center justify-between">
              <p className="eyebrow">{c.setup}</p>
              <span className="ltr-num text-xs text-ink-500">2 / 3</span>
            </div>
            <ol className="mt-2.5 flex flex-wrap gap-2">
              {SETUP_KEYS.map((key, i) => (
                <li key={key} className="flex flex-none items-center gap-2 rounded-in bg-white/55 py-2 pe-3 ps-2">
                  <span
                    className={cn(
                      'grid h-5 w-5 shrink-0 place-items-center rounded-full font-mono text-mono-lg font-semibold',
                      i < 2 ? 'bg-success-ink text-white' : 'border border-ink-300 text-ink-500',
                    )}
                  >
                    {i < 2 ? <Icon name="check" size={10} strokeWidth={3} /> : <span className="tnum">{i + 1}</span>}
                  </span>
                  <span className={cn('text-xs font-medium', i < 2 ? 'text-ink-800' : 'text-ink-500')}>{t(key)}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      {/* the notes ride the pane's edges, never its content */}
      <FloatingNote icon="key" text={c.sealed} className="-top-6 start-[38%]" delay={HERO_SPARK_LEAD} />
      <FloatingNote icon="activity" text={c.synced} className="-bottom-5 end-10" delay={HERO_SPARK_LEAD + 0.12} />
    </motion.div>
  );
}

function FloatingNote({ icon, text, className, delay }: { icon: IconName; text: string; className: string; delay: number }) {
  const reduce = useReduce();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ ...T.enter, delay }}
      className={cn('sheet absolute hidden items-center gap-2 rounded-full py-1.5 pe-3.5 ps-1.5 text-xs font-semibold text-ink-800 md:flex', className)}
    >
      <span className="grid h-6 w-6 place-items-center rounded-full bg-ink-900 text-white">
        <Icon name={icon} size={12} />
      </span>
      {text}
    </motion.div>
  );
}
