'use client';

import { motion, type TargetAndTransition } from 'framer-motion';
import { Fragment } from 'react';

import { cn } from '@/lib/cn';
import { sentencesOf } from '@/lib/text';
import { DUR, EASE, EASE_EXIT, HERO_LEAD, STAGE, heroChild, heroChildFlat, heroParent, heroStateOf } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { useStagePhase } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';

import { CONTAINER } from './Section';
import { siteCopy } from './content';
import { useSiteLinks } from './SiteLinks';
import { HeroVisual } from './eco/HeroVisual';

type HeroState = ReturnType<typeof heroStateOf>;

/** Where a word of the hero's title is, in each state: risen into place, waiting under its mask, or gone out of the top of it. */
function wordAt(state: HeroState, reduce: boolean): TargetAndTransition {
  if (state === 'shown') return { opacity: 1, y: 0 };
  if (reduce) return { opacity: 0, y: 0 };
  return state === 'gone' ? { opacity: 0, y: '-0.7em' } : { opacity: 0, y: '0.9em' };
}

/**
 * Each word of a line rises out of a mask, one after another: the hero's
 * entrance, and the only place the site animates type (ADR-084). Scrolled past
 * on a desktop, the words leave out of the top of their masks, faster than
 * they came, and rise again on the way back (ADR-088). Words wrap freely;
 * `text-balance` on the heading evens the lines. `accent` paints the line's
 * last word in the living colour (`.brand-ink`, ADR-090). Under reduced motion the words fade in together,
 * with nothing travelling.
 */
function RisingLine({ text, delay, state, className, accent = false }: { text: string; delay: number; state: HeroState; className?: string; accent?: boolean }) {
  const reduce = useReduce();
  const words = text.split(' ');
  return (
    <span className={cn('block', className)}>
      {words.map((word, at) => (
        <Fragment key={`${word}-${at}`}>
          {at > 0 ? ' ' : null}
          <span className="inline-block overflow-hidden pb-[0.1em] align-top">
            <motion.span
              className={cn('inline-block', accent && at === words.length - 1 && 'brand-ink')}
              initial={reduce ? { opacity: 0, y: 0 } : { opacity: 0, y: '0.9em' }}
              animate={wordAt(state, reduce)}
              transition={
                state === 'shown'
                  ? { duration: reduce ? DUR.enter : 0.7, ease: EASE, delay: reduce ? delay : delay + at * 0.06 }
                  : { duration: STAGE.exit, ease: EASE_EXIT, delay: at * 0.015 }
              }
            >
              {word}
            </motion.span>
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/**
 * The first screen (ADR-084): the brand line, a two-line promise, one sentence
 * of how, two actions, and the Eco scene beside them. Nothing else: the
 * security points that used to sit under the buttons live on the Security page,
 * and the example workspace has its own block below.
 *
 * As tall as what it holds (ADR-090), one block's padding under the bar, so the
 * next block's head shows on the first screen: a hero that fills the screen
 * reads as the whole page, and fewer visitors scroll past it.
 *
 * It animates on MOUNT, the one block that does, because it is on screen when
 * the page arrives; on a desktop it leaves when scrolled past and comes back
 * when scrolled to (`useStagePhase('in')`, ADR-088).
 */
export function SiteHero() {
  const { locale } = usePrefs();
  const links = useSiteLinks();
  const copy = siteCopy(locale);
  const reduce = useReduce();
  const child = reduce ? heroChildFlat : heroChild;
  const { ref: hero, phase } = useStagePhase<HTMLElement>('in');
  const state = heroStateOf(phase);
  const [first, second] = copy.hero.title;
  const [lead = '', ...others] = sentencesOf(copy.hero.lede);
  const rest = others.join(' ');

  return (
    <section ref={hero} id="hero" data-block="hero" className="relative py-8 lg:py-12">
      <div data-stage className={cn(CONTAINER, 'grid items-center gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16')}>
        <motion.div variants={heroParent} initial="hidden" animate={state} custom={HERO_LEAD} className="max-w-[40rem]">
          <motion.p data-reveal variants={child} className="chip gap-2 py-1 pe-3 ps-1.5 text-xs font-semibold text-ink-800">
            <span className="bg-brand-mark grid h-5 w-5 place-items-center rounded-full text-white" aria-hidden>
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
            </span>
            {copy.hero.eyebrow}
          </motion.p>

          <h1 className="mt-6 text-balance text-site-display font-semibold text-ink-900">
            <RisingLine text={first} delay={HERO_LEAD + 0.08} state={state} />
            <RisingLine text={second} delay={HERO_LEAD + 0.08 + 0.3} state={state} className="text-ink-600" accent />
          </h1>

          {/* the lede leads with its instruction: the first sentence in ink, the rest in the softer ink */}
          <motion.p data-reveal variants={child} className="mt-6 max-w-[34rem] text-pretty text-site-lede-lg text-ink-600">
            <span className="font-semibold text-ink-900">{lead}</span> {rest}
          </motion.p>

          <motion.div data-reveal variants={child} className="mt-8 flex flex-wrap items-center gap-3">
            <ButtonLink href={links.signup} variant="solid" size="lg" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {copy.startFree}
            </ButtonLink>
            <ButtonLink href="/how-it-works" variant="outline" size="lg">
              {copy.seeHow}
            </ButtonLink>
          </motion.div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: reduce ? 1 : 0.94 }}
          animate={state === 'shown' ? { opacity: 1, scale: 1 } : { opacity: 0, scale: reduce ? 1 : 0.94 }}
          transition={state === 'shown' ? { duration: 0.9, ease: EASE, delay: HERO_LEAD + 0.15 } : { duration: STAGE.exit, ease: EASE_EXIT }}
        >
          <HeroVisual />
        </motion.div>
      </div>
    </section>
  );
}
