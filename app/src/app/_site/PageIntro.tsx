'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { DUR, EASE, EASE_EXIT, HERO_LEAD, REVEAL, STAGE, heroChild, heroChildFlat, heroParent, heroStateOf } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';
import { useStagePhase } from '@/components/motion/Reveal';
import type { IconName } from '@/components/ui/Icon';

import { IconTile } from './IconTile';
import { CONTAINER } from './Section';

/**
 * The top of every page that is not the landing (ADR-084): its mark, its name,
 * one sentence, and what to do, arriving on mount like the landing's hero, in
 * the same clock, and leaving and coming back with it on a desktop (ADR-088).
 * `aside` takes the end column on a wide screen (a fact, a card); without it
 * the head runs the whole width. One block's padding under the bar and above
 * the first section, like the hero (ADR-090).
 */
export function PageIntro({
  icon,
  eyebrow,
  title,
  lede,
  actions,
  aside,
}: {
  icon: IconName;
  eyebrow: string;
  title: string;
  lede: string;
  actions?: ReactNode;
  aside?: ReactNode;
}) {
  const reduce = useReduce();
  const child = reduce ? heroChildFlat : heroChild;
  const { ref, phase } = useStagePhase<HTMLElement>('in');
  const state = heroStateOf(phase);
  return (
    <header ref={ref} className={cn(CONTAINER, 'py-8 lg:py-12')}>
      <div className={cn('grid gap-8', aside !== undefined && 'lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-16')}>
        <motion.div variants={heroParent} initial="hidden" animate={state} custom={HERO_LEAD} className="max-w-[44rem]">
          <motion.div data-reveal variants={child} className="flex items-center gap-3">
            <IconTile name={icon} tone="ink" />
            <p className="eyebrow">{eyebrow}</p>
          </motion.div>
          <motion.h1 data-reveal variants={child} className="mt-6 text-balance text-site-hero font-semibold text-ink-900">
            {title}
          </motion.h1>
          <motion.p data-reveal variants={child} className="mt-6 max-w-[38rem] text-pretty text-site-lede-lg text-ink-600">
            {lede}
          </motion.p>
          {actions ? (
            <motion.div data-reveal variants={child} className="mt-8 flex flex-wrap items-center gap-3">
              {actions}
            </motion.div>
          ) : null}
        </motion.div>
        {aside ? (
          <motion.div
            data-reveal
            initial={{ [REVEAL]: 0, y: reduce ? 0 : 14 }}
            animate={state === 'shown' ? { [REVEAL]: 1, y: 0 } : { [REVEAL]: 0, y: reduce ? 0 : state === 'gone' ? -STAGE.lift : 14 }}
            transition={state === 'shown' ? { duration: DUR.enter, ease: EASE, delay: HERO_LEAD + 0.2 } : { duration: STAGE.exit, ease: EASE_EXIT }}
          >
            {aside}
          </motion.div>
        ) : null}
      </div>
    </header>
  );
}
