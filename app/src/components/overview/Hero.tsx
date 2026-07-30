'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';

import { cn } from '@/lib/cn';
import { compact, since } from '@/lib/format';
import { swapVariants } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { ClipRibbon } from '@/components/overview/ClipRibbon';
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
      <ClipRibbon />

      {/* `lg:pe-[240px]` reserves the ribbon's column. Without it the hero's text
          runs under a rotating object — which reads as a layout bug, not depth.
          The ribbon hides itself below `lg`, and the padding goes with it. */}
      <div className="relative flex min-h-[236px] flex-col justify-between gap-5 p-6 lg:pe-[240px]">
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

          <N8nPulse />
        </div>
      </div>
    </section>
  );
}

/**
 * The automation's heartbeat — one dot, four states it can actually be in.
 *
 * The design source drew a single pulsing dot and rendered it only when a pulse
 * existed, so the two states that matter most — "never connected" and "connected
 * but the workflow is not installed" — showed **nothing at all**, which is the
 * one moment the owner needs to be told something. The states come straight from
 * `deriveAutomation`, so this cannot claim a health the data does not support.
 *
 * It stays a dot on purpose (the owner's constraint): the difference is carried
 * by fill, ring and motion, not by size or an icon. Only the live state animates
 * — a pulse that never stops means nothing, and a pulse on a dead connection is
 * a lie.
 */
function N8nPulse() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const a = view.automation;

  const state = !view.data.n8n.connected
    ? 'offline'
    : !view.data.n8n.workflowInstalled
      ? 'setup'
      : a.failedRuns > 0
        ? 'degraded'
        : 'live';

  const S = {
    live: {
      dot: 'bg-brand-lift',
      ring: 'border-brand-lift/70',
      pulse: true,
      text: 'text-white/60',
      label: a.lastPulse ? `n8n · ${since(a.lastPulse, locale)}` : 'n8n · شغّال',
      href: null as string | null,
    },
    degraded: {
      dot: 'bg-warning-lift',
      ring: 'border-warning-lift/60',
      pulse: false,
      text: 'text-warning-lift/90',
      label: `n8n · ${a.failedRuns} تشغيلة فشلت`,
      href: '/connections',
    },
    setup: {
      // hollow, not filled: the connection exists, the work does not
      dot: 'bg-transparent border border-white/70',
      ring: 'border-white/25',
      pulse: false,
      text: 'text-white/70',
      label: 'n8n · الـworkflow مش مثبّت',
      href: '/connections',
    },
    offline: {
      dot: 'bg-white/25',
      ring: 'border-white/10',
      pulse: false,
      text: 'text-white/45',
      label: 'n8n · مش مربوط',
      href: '/connections',
    },
  }[state];

  const body = (
    <>
      <span className="relative grid h-[14px] w-[14px] place-items-center">
        <span className={cn('h-[6px] w-[6px] rounded-full', S.dot)} />
        <span aria-hidden className={cn('absolute inset-0 rounded-full border', S.ring, S.pulse && 'animate-pulse-ring')} />
      </span>
      {S.label}
    </>
  );

  const className = cn('ms-auto flex items-center gap-2 font-mono text-mono-sm', S.text);

  /* A state that needs action is a link; a healthy one is a readout. A readout
     that looks clickable and is not is its own small lie. */
  return S.href ? (
    <Link href={S.href} className={cn(className, 'rounded-in px-1 underline-offset-4 hover:underline')}>
      {body}
    </Link>
  ) : (
    <span className={className}>{body}</span>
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
      {/* The design source used a washed critical tint here, which on the hero's
          near-black gradient read as a faint pink smudge — barely legible and
          fighting the warm palette. A solid persimmon gradient sits ON the black
          instead of floating over it, and both stops are existing brand tokens,
          so no new colour enters the system. */}
      <span className="mb-3 inline-flex items-center gap-[6px] rounded-full bg-gradient-to-l from-brand-600 to-brand-500 px-[10px] py-[3px] text-xs font-medium text-white shadow-[0_1px_10px_rgb(217_84_43_/_0.45)]">
        <Icon name="alert" size={12} />
        {t('ov.hero.blockedCount', { n: view.alerts.length })}
      </span>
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
              {/* The fix label is INLINE, inside the same text flow, so it hugs
                  the end of the sentence whatever its length. It used to be a
                  flex sibling pinned to the far edge by `flex-1` on the text,
                  which left a long gap of nothing between a short warning and its
                  own action — and made the column of labels read as a separate
                  list that happened to be next to the alerts. */}
              <span className="min-w-0 flex-1 text-body leading-snug text-white/85">
                <span className="font-medium text-white">{t(a.titleKey, a.params)}</span>
                <span className="text-white/60"> — {t(a.detailKey, a.params)}</span>{' '}
                <span className="ms-1 inline-flex items-center gap-[3px] whitespace-nowrap rounded-full border border-white/20 bg-white/10 px-[7px] py-[1px] align-middle font-mono text-mono-sm text-white/70 transition-colors duration-150 ease-brand group-hover/alert:border-white/40 group-hover/alert:bg-white/20 group-hover/alert:text-white">
                  {t(a.fixLabelKey)}
                  <Icon name="chevron-left" size={10} className="ltr:rotate-180" />
                </span>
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
