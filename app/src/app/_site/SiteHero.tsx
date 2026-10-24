'use client';

import { motion } from 'framer-motion';
import { Fragment, useRef } from 'react';

import { cn } from '@/lib/cn';
import { sentencesOf } from '@/lib/text';
import { DUR, EASE, HERO_LEAD, heroChild, heroChildFlat, heroParent } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { ButtonLink } from '@/components/ui/Button';

import { CONTAINER } from './Section';
import { SITE_URLS, siteCopy } from './content';
import { HeroVisual } from './eco/HeroVisual';

/**
 * Each word of a line rises out of a mask, one after another — the hero's
 * entrance, and the only place the site animates type (ADR-084). Words wrap
 * freely; `text-balance` on the heading evens the lines. `accent` paints the
 * line's last word in the brand ink. Under reduced motion the words fade in
 * together, with nothing travelling.
 */
function RisingLine({ text, delay, className, accent = false }: { text: string; delay: number; className?: string; accent?: boolean }) {
  const reduce = useReduce();
  const words = text.split(' ');
  return (
    <span className={cn('block', className)}>
      {words.map((word, at) => (
        <Fragment key={`${word}-${at}`}>
          {at > 0 ? ' ' : null}
          <span className="inline-block overflow-hidden pb-[0.1em] align-top">
            <motion.span
              className={cn('inline-block', accent && at === words.length - 1 && 'text-brand-600')}
              initial={reduce ? { opacity: 0, y: 0 } : { opacity: 0, y: '0.9em' }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduce ? DUR.enter : 0.7, ease: EASE, delay: reduce ? delay : delay + at * 0.06 }}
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
 * of how, two actions — and the Eco scene beside them. Nothing else: the
 * security points that used to sit under the buttons live on the Security page,
 * and the example workspace has its own block below.
 *
 * It animates on MOUNT — the one block that does — because it is on screen when
 * the page arrives.
 */
export function SiteHero() {
  const { locale } = usePrefs();
  const copy = siteCopy(locale);
  const reduce = useReduce();
  const child = reduce ? heroChildFlat : heroChild;
  const hero = useRef<HTMLElement>(null);
  const [first, second] = copy.hero.title;
  const [lead = '', ...others] = sentencesOf(copy.hero.lede);
  const rest = others.join(' ');

  return (
    <section ref={hero} id="hero" data-block="hero" className="relative pb-8 pt-10 lg:flex lg:min-h-[calc(100svh-88px)] lg:flex-col lg:justify-center lg:pb-10 lg:pt-6">
      <div className={cn(CONTAINER, 'grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-8')}>
        <motion.div variants={heroParent} initial="hidden" animate="shown" custom={HERO_LEAD} className="max-w-[40rem]">
          <motion.p variants={child} className="chip gap-2 py-1 pe-3 ps-1.5 text-xs font-semibold text-ink-800">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-500 text-white" aria-hidden>
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
            </span>
            {copy.hero.eyebrow}
          </motion.p>

          <h1 className="mt-6 text-balance text-site-display font-semibold text-ink-900">
            <RisingLine text={first} delay={HERO_LEAD + 0.08} />
            <RisingLine text={second} delay={HERO_LEAD + 0.08 + 0.3} className="text-ink-600" accent />
          </h1>

          {/* the lede leads with its instruction: the first sentence in ink, the rest in the softer ink */}
          <motion.p variants={child} className="mt-6 max-w-[34rem] text-pretty text-site-lede-lg text-ink-600">
            <span className="font-semibold text-ink-900">{lead}</span> {rest}
          </motion.p>

          <motion.div variants={child} className="mt-9 flex flex-wrap items-center gap-3">
            <ButtonLink href={SITE_URLS.signup} variant="solid" size="lg" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {copy.startFree}
            </ButtonLink>
            <ButtonLink href="/how-it-works" variant="outline" size="lg">
              {copy.seeHow}
            </ButtonLink>
          </motion.div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: reduce ? 1 : 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, ease: EASE, delay: HERO_LEAD + 0.15 }}
        >
          <HeroVisual hero={hero} />
        </motion.div>
      </div>
    </section>
  );
}
