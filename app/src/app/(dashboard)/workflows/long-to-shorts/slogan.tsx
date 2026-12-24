'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

import { cn } from '@/lib/cn';
import { SPRING } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { usePlatformCycle } from '@/components/platforms/PlatformTheme';

import { flightOf, sloganParts, sloganWords, type Flight, type WordBox } from './slogan-model';

/** how long the whole sentence stands before it becomes the slogan */
export const SLOGAN_HOLD_MS = 2400;

const IN_PLACE: Flight = { x: 0, y: 0, scale: 1 };

// worn by a word in both places it is drawn: with one tracking of its own (the type steps each carry another),
// its width follows its size alone, so it does not change on the first frame of the move
const WORD = 'inline-block uppercase tracking-tight';

const FADE = 'transition-opacity duration-300 ease-brand';

function boxOf(node: HTMLElement): WordBox {
  const { left, top, height } = node.getBoundingClientRect();
  return { left, top, height, fontSize: parseFloat(window.getComputedStyle(node).fontSize) };
}

/**
 * The header's sentence, which becomes the workflow's slogan once per opening: its small words leave, and the three
 * that make the slogan travel to stand side by side, each starting at the size it had. Both are laid out in one grid
 * cell from the start, so the header keeps its height. A screen reader hears the sentence alone.
 *
 * @param held keeps the sentence while something else has the reader's attention (the tour, a window over the page)
 */
export function Slogan({ held = false }: { held?: boolean }) {
  const t = useT();
  const { moving } = usePlatformCycle();
  const [flights, setFlights] = useState<readonly Flight[] | null>(null);
  const moved = flights !== null;
  const from = useRef<(HTMLSpanElement | null)[]>([]);
  const to = useRef<(HTMLSpanElement | null)[]>([]);
  const lede = t('lts.lede');
  const slogan = t('lts.slogan');

  useEffect(() => {
    // `moving` is false while paused, in a hidden window and under reduced motion: the sentence then stays
    if (moved || held || !moving) return;
    const timer = window.setTimeout(() => {
      setFlights(
        sloganWords(slogan).map((_, index) => {
          const start = from.current[index];
          const end = to.current[index];
          return start && end ? flightOf(boxOf(start), boxOf(end)) : IN_PLACE;
        }),
      );
    }, SLOGAN_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [moved, held, moving, slogan]);

  return (
    <span className="grid" data-slogan={moved ? 'moved' : 'sentence'}>
      <span className="sr-only">{lede}</span>
      <span aria-hidden className="self-center [grid-area:1/1]">
        {sloganParts(lede, slogan).map(({ text, word }, index) =>
          word === null ? (
            <span key={index} className={cn(FADE, moved && 'opacity-0')}>
              {text}
            </span>
          ) : (
            <span
              key={index}
              ref={(node) => {
                from.current[word] = node;
              }}
              className={cn(WORD, 'font-bold text-ink-900', moved && 'invisible')}
            >
              {text}
            </span>
          ),
        )}
      </span>
      <span aria-hidden className={cn('self-center text-lead font-bold text-ink-900 [grid-area:1/1] sm:text-page', !moved && 'invisible')}>
        {sloganWords(slogan).map(({ word, comma }, index) => (
          <Fragment key={index}>
            {/* mounted afresh when the move starts: only a new element takes `initial` */}
            <motion.span
              key={moved ? 'moved' : 'waiting'}
              data-slogan-word
              ref={(node) => {
                to.current[index] = node;
              }}
              className={WORD}
              style={{ originX: 0, originY: 0 }}
              initial={flights?.[index] ?? false}
              animate={{ x: 0, y: 0, scale: 1 }}
              transition={SPRING.settle}
            >
              {word}
            </motion.span>
            <span className={cn(FADE, !moved && 'opacity-0')}>{comma}</span>{' '}
          </Fragment>
        ))}
      </span>
    </span>
  );
}
