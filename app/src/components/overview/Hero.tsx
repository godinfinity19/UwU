'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';

import { cn } from '@/lib/cn';
import { compact, since } from '@/lib/format';
import { HERO_ROW_LEAD, heroChild, heroChildFlat, heroParent } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { HeroSparkles } from '@/components/overview/HeroSparkles';
import { HeroTicker } from '@/components/overview/HeroTicker';
import { RecentVideo } from '@/components/overview/RecentVideo';
import { ParallaxPoster } from '@/components/motion/ParallaxPoster';
import { useReduce } from '@/components/motion/reduce';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { SkelBlock, SkelLine } from '@/components/ui/States';

export function Hero() {
  const { view, stateOf, openOverlay } = useStudio();
  const t = useT();
  const child = useHeroChild();
  const state = stateOf('hero');

  if (state === 'loading') {
    return (
      <div className="relative h-[196px] overflow-hidden rounded-card border border-ink-900 bg-ink-900 p-5">
        <div className="flex flex-col gap-3">
          <SkelLine w={120} h={9} className="opacity-20" />
          <SkelBlock className="h-7 w-[58%] opacity-20" />
          <SkelLine w="40%" h={8} className="opacity-20" />
        </div>
      </div>
    );
  }

  return (
    <section className="on-ink relative isolate min-h-[204px] overflow-hidden rounded-card border border-ink-900 text-white shadow-card">
      <ParallaxPoster accent={view.data.sources[0]?.tint ?? '#D9542B'} />
      <HeroSparkles />
      <RecentVideo />

      <N8nPulse />

      <div className="relative flex min-h-[204px] flex-col justify-between gap-4 p-5">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:pe-[300px]">
          <div className="min-w-0 flex-1">
            <AnimatePresence mode="wait">
              <motion.div key={view.hero} variants={heroParent} initial="hidden" animate="shown" exit="out">
                {view.hero === 'setup' ? <Setup /> : view.hero === 'alert' ? <Alerts /> : <Live />}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <motion.div
          className="flex flex-wrap items-center gap-3"
          variants={heroParent}
          custom={HERO_ROW_LEAD}
          initial="hidden"
          animate="shown"
        >
          <motion.div variants={child} className="flex flex-wrap items-center gap-2">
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
          </motion.div>

          <motion.div variants={child} className="min-w-0 flex-1 basis-full sm:basis-0">
            <HeroTicker />
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

function useHeroChild() {
  return useReduce() ? heroChildFlat : heroChild;
}

function N8nPulse() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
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
      label: a.lastPulse
        ? `n8n · ${since(a.lastPulse, locale)}`
        : isAr
          ? 'n8n · نشِط'
          : 'n8n · active',
      href: null as string | null,
    },
    degraded: {
      dot: 'bg-warning-lift',
      ring: 'border-warning-lift/60',
      pulse: false,
      text: 'text-warning-lift/90',
      label: isAr ? `n8n · ${a.failedRuns} تشغيلة فشلت` : `n8n · ${a.failedRuns} failed`,
      href: '/connections',
    },
    setup: {
      dot: 'bg-transparent border border-white/70',
      ring: 'border-white/25',
      pulse: false,
      text: 'text-white/70',
      label: isAr ? 'n8n · الـworkflow غير مثبّت' : 'n8n · workflow not installed',
      href: '/connections',
    },
    offline: {
      dot: 'bg-white/25',
      ring: 'border-white/10',
      pulse: false,
      text: 'text-white/45',
      label: isAr ? 'n8n · غير مربوط' : 'n8n · disconnected',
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

  const className = cn(
    'absolute end-6 top-5 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-ink-900/55 px-[10px] py-[5px] font-mono text-mono-sm backdrop-blur-[6px]',
    S.text,
  );

  return S.href ? (
    <Link
      href={S.href}
      className={cn(className, 'transition-colors duration-240 ease-brand hover:border-white/30 hover:bg-ink-900/75')}
    >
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
  const child = useHeroChild();

  return (
    <div className="max-w-prose">
      <motion.div variants={child}>
        <StatusPill tone="ok" className="mb-3 border-white/25 bg-ink-850 text-white">
          {t('ov.hero.allGood')}
        </StatusPill>
      </motion.div>
      <motion.h2 variants={child} className="text-hero font-semibold text-white">
        {t('ov.hero.liveTitle', {
          clips: compact(view.publishing.publishedClips, locale),
          ready: view.clips.counts.approved,
        })}
      </motion.h2>
      <motion.p variants={child} className="mt-2 text-body leading-relaxed text-white/70">
        {t('ov.hero.liveBody', { n: view.clips.counts.draft })}
      </motion.p>
    </div>
  );
}

function Setup() {
  const t = useT();
  const child = useHeroChild();

  return (
    <div className="max-w-prose">
      <motion.div variants={child}>
        <StatusPill tone="info" className="mb-3 border-white/25 bg-ink-850 text-white">
          {t('ov.hero.firstRun')}
        </StatusPill>
      </motion.div>
      <motion.h2 variants={child} className="text-hero font-semibold text-white">
        {t('ov.hero.setupTitle')}
      </motion.h2>
      <motion.p variants={child} className="mt-2 text-body leading-relaxed text-white/70">
        {t('ov.hero.setupBody')}
      </motion.p>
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
  const child = useHeroChild();
  const shown = view.alerts.slice(0, 3);
  const rest = view.alerts.length - shown.length;

  return (
    <div className="max-w-prose">
      {/*
        Black-dominant, with persimmon only where it lands.

        Two earlier tries were wrong in opposite directions: a washed critical
        tint that read as a pink smudge, then a full persimmon fill that shouted
        over the headline it was meant to introduce. This is the version that
        sits ON the hero instead of on top of it — ~70% ink so it belongs to the
        black field, the brand colour arriving only at the tail, and an
        off-centre highlight stop so the sweep does not read as the default
        two-stop gradient every dashboard ships. The hairline and the glow are
        persimmon at low alpha, which is what stops the dark pill from
        disappearing into the dark hero.
      */}
      <motion.span
        variants={child}
        className="mb-[10px] inline-flex items-center gap-[5px] rounded-full px-[9px] py-[2px] text-mono-lg font-medium text-white/95 shadow-[0_2px_12px_rgb(0_0_0_/_0.45),inset_0_1px_0_rgb(255_255_255_/_0.06)]"
        style={{
          /*
            No border, and the orange never reaches full strength.
            Six stops instead of four, each one a short step from the last, so the
            black does not *meet* the persimmon — it dissolves into it. The final
            stop is `#B8421F` at 72% over the near-black beneath it, which is what
            keeps the tail readable as a colour rather than as a bright edge: a
            100%-opaque terminal stop on a dark plate always reads as a rim.
          */
          backgroundImage:
            'linear-gradient(101deg, #141316 0%, #1A191D 30%, #241F21 52%, #33231D 68%, #55291B 84%, rgb(184 66 31 / 0.72) 100%)',
        }}
      >
        <Icon name="alert" size={10} className="text-brand-lift/85" />
        {t('ov.hero.blockedCount', { n: view.alerts.length })}
      </motion.span>
      <motion.h2 variants={child} className="text-hero font-semibold text-white">
        {t('ov.hero.alertTitle')}
      </motion.h2>

      <ul className="mt-3 flex flex-col gap-[6px]">
        {shown.map((a) => (
          <motion.li key={a.id} variants={child}>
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
                {/*
                  A link, not a chip. It was a bordered pill, which made every
                  alert end in a small box — three of them stacked read as a
                  column of buttons parked beside the sentences rather than as
                  part of them. Underlined text in the sentence's own colour is
                  the oldest and least noisy way to say "this is the way out",
                  and it costs the row no height at all.

                  `decoration-white/30` at rest and full white on hover keeps the
                  underline present without letting it compete with the words.
                */}
                <span className="ms-1 whitespace-nowrap font-medium text-white/85 underline decoration-white/30 decoration-1 underline-offset-[3px] transition-[color,text-decoration-color] duration-150 ease-brand group-hover/alert:text-white group-hover/alert:decoration-white">
                  {t(a.fixLabelKey)}
                </span>
              </span>
            </Link>
          </motion.li>
        ))}
      </ul>

      {rest > 0 ? (
        <motion.p variants={child} className="mt-2 ps-1 font-mono text-mono-sm text-white/50">
          {t('unit.andMore', { n: rest })}
        </motion.p>
      ) : null}
    </div>
  );
}
