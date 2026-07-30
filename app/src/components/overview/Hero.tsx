'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';

import { compact, since } from '@/lib/format';
import { swapVariants } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { ParallaxPoster } from '@/components/motion/ParallaxPoster';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { SkelBlock, SkelLine } from '@/components/ui/States';

/**
 * The hero, in three states.
 *
 * `setup` — R6. A new workspace is guided, never rendered as a wall of zeroes.
 * `alert` — every blocking failure in the product, with its route to a fix (R1).
 * `live`  — the boring, correct state, which most days is the right answer.
 *
 * The state is derived, not chosen: it falls out of whether anything is wrong.
 * That is why "everything is fine" cannot be faked by a card that forgot to
 * check, and why fixing the last alert visibly changes the top of the page.
 */
export function Hero() {
  const { view, stateOf, openOverlay } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const state = stateOf('hero');

  if (state === 'loading') {
    return (
      <div className="relative h-[236px] overflow-hidden rounded-card border border-ink-900 bg-ink-900 p-6">
        <div className="flex flex-col gap-4">
          <SkelLine w={120} h={9} className="opacity-20" />
          <SkelBlock className="h-8 w-[62%] opacity-20" />
          <SkelLine w="42%" h={8} className="opacity-20" />
        </div>
      </div>
    );
  }

  /**
   * `ParallaxPoster` is a *background layer* — `absolute inset-0 -z-10`. It has
   * to live inside a positioned, sized wrapper. Used as the outer element it has
   * no positioned ancestor to resolve against, so it lays itself out against the
   * viewport and the whole hero escapes to sit under the page.
   */
  return (
    <section className="on-ink relative isolate min-h-[236px] overflow-hidden rounded-card border border-ink-900 text-white shadow-card">
      <ParallaxPoster accent={view.data.sources[0]?.tint ?? '#D9542B'} />

      <div className="relative flex min-h-[236px] flex-col justify-between gap-5 p-6">
        <AnimatePresence mode="wait">
          <motion.div key={view.hero} variants={swapVariants} initial="enter" animate="center" exit="exit">
            {view.hero === 'setup' ? <Setup /> : view.hero === 'alert' ? <Alerts /> : <Live />}
          </motion.div>
        </AnimatePresence>

        <div className="flex flex-wrap items-center gap-2">
          {view.hero === 'setup' ? (
            <ButtonLink href="/connections" variant="onInkSolid" icon="link">
              {t('ov.hero.setupCta')}
            </ButtonLink>
          ) : (
            <>
              <Button variant="onInkSolid" icon="wand" onClick={() => openOverlay({ kind: 'manualUrl' })}>
                {t(view.automation.primaryAction.labelKey)}
              </Button>
              <ButtonLink href="/pipeline" variant="onInk" icon="layers">
                {t('nav.pipeline')}
                {view.clips.counts.draft > 0 ? ` · ${view.clips.counts.draft}` : ''}
              </ButtonLink>
            </>
          )}

          {view.automation.lastPulse ? (
            <span className="ms-auto flex items-center gap-2 font-mono text-mono-sm text-white/55">
              <span className="relative grid h-[14px] w-[14px] place-items-center">
                <span className="h-[6px] w-[6px] rounded-full bg-brand-lift" />
                <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-lift" />
              </span>
              n8n · {since(view.automation.lastPulse, locale)}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Live() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  return (
    <div className="max-w-prose">
      <StatusPill tone="ok" className="mb-3 border-white/25 bg-white/10 text-white">
        {t('ov.hero.allGood')}
      </StatusPill>
      {/*
        h2, not h1. `PageHeader` already emitted the page's only h1 immediately
        above this, so a second one at level 1 gives the route two top-level
        headings — a heading rotor that lands twice at the top, and a type scale
        (hero 26px) that outranks the page title (24px) it is subordinate to.
      */}
      <h2 className="text-hero font-semibold text-white">
        {t('ov.hero.liveTitle', {
          clips: compact(view.publishing.publishedClips, locale),
          ready: view.clips.counts.approved,
        })}
      </h2>
      <p className="mt-2 text-body leading-relaxed text-white/70">
        {t('ov.hero.liveBody', { n: view.clips.counts.draft })}
      </p>
    </div>
  );
}

function Setup() {
  const t = useT();
  return (
    <div className="max-w-prose">
      <StatusPill tone="info" className="mb-3 border-white/25 bg-white/10 text-white">
        {t('ov.hero.firstRun')}
      </StatusPill>
      <h2 className="text-hero font-semibold text-white">{t('ov.hero.setupTitle')}</h2>
      <p className="mt-2 text-body leading-relaxed text-white/70">{t('ov.hero.setupBody')}</p>
    </div>
  );
}

/**
 * Alerts are listed, not summarised. "3 issues" is a number the reader has to
 * go and expand; three sentences with three links is the same space doing the
 * work for them.
 */
function Alerts() {
  const { view } = useStudio();
  const t = useT();
  const shown = view.alerts.slice(0, 3);
  const rest = view.alerts.length - shown.length;

  return (
    <div className="max-w-prose">
      <StatusPill tone="bad" className="mb-3 border-critical-lift/40 bg-critical-lift/15 text-white">
        {t('ov.hero.blockedCount', { n: view.alerts.length })}
      </StatusPill>
      <h2 className="text-hero font-semibold text-white">{t('ov.hero.alertTitle')}</h2>

      <ul className="mt-3 flex flex-col gap-[6px]">
        {shown.map((a) => (
          <li key={a.id}>
            <Link
              href={a.fixHref}
              className="group/alert flex items-start gap-2 rounded-in px-1 py-[3px] transition-colors duration-150 ease-brand hover:bg-white/10"
            >
              <Icon
                name={a.tone === 'critical' ? 'x-circle' : 'alert'}
                size={14}
                className={a.tone === 'critical' ? 'mt-[3px] shrink-0 text-critical-lift' : 'mt-[3px] shrink-0 text-warning-lift'}
              />
              <span className="min-w-0 flex-1 text-body leading-snug text-white/85">
                <span className="font-medium text-white">{t(a.titleKey, a.params)}</span>
                <span className="text-white/60"> — {t(a.detailKey, a.params)}</span>
              </span>
              <span className="mt-[2px] shrink-0 font-mono text-mono-sm text-white/50 underline-offset-2 group-hover/alert:text-white group-hover/alert:underline">
                {t(a.fixLabelKey)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {rest > 0 ? (
        <p className="mt-2 ps-1 font-mono text-mono-sm text-white/50">{t('unit.andMore', { n: rest })}</p>
      ) : null}
    </div>
  );
}
