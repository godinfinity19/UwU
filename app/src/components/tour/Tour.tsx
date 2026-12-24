'use client';

import { motion } from 'framer-motion';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { pageDirection } from '@/lib/anchor';
import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { useDialog } from '@/lib/useDialog';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { Portal } from '@/components/ui/Portal';

import { litBox, placeNote, type Box } from './place';

/**
 * ── A tour of a page (ADR-114 #12) ───────────────────────────────────────────
 *
 * The page dims, one part of it is lit, and a note beside that part says what
 * to do there. One component for every workflow's page: a page hands in its
 * steps, each naming the part it is about and its words.
 *
 * It is a dialog, built from the product's own parts (`Portal`, `useDialog`):
 * Escape ends it, Tab stays inside the note, and focus goes back to what
 * opened it. The first focus is "Next", so Enter walks the tour rather than
 * leaving it. A step whose part is not on the page is left out; the steps are
 * settled when the tour opens, so the count never changes under the reader.
 *
 * The dimming is one shadow around the lit part, a sibling of the note: the
 * note is glass, and glass under anything that fades blurs nothing (ADR-089),
 * so only the note itself fades in. Under reduced motion nothing moves.
 */

export type TourStep = {
  readonly id: string;
  /** the part of the page this step is about */
  readonly find: () => HTMLElement | null;
  readonly title: string;
  readonly body: string;
};

/** A note's height before it has been measured: about three lines of words and its buttons. */
const FIRST_GUESS_PX = 210;
/** How the light and the note travel from one step to the next. Never worn on the first placing: nothing flies in. */
const GLIDE = 'duration-300 ease-brand motion-reduce:transition-none';

export function Tour({ open, steps, onClose }: { open: boolean; steps: readonly TourStep[]; onClose: () => void }) {
  // mounted afresh each time it opens, so every tour starts at its first step
  return open ? <Running steps={steps} onClose={onClose} /> : null;
}

function Running({ steps, onClose }: { steps: readonly TourStep[]; onClose: () => void }) {
  const t = useT();
  const reduce = useReduce();
  const note = useRef<HTMLDivElement | null>(null);
  const primary = useRef<HTMLButtonElement | null>(null);
  const titleId = useSteadyId();
  const bodyId = useSteadyId();
  const [shown] = useState(() => steps.filter((step) => step.find() !== null));
  const [index, setIndex] = useState(0);
  const [lit, setLit] = useState<Box | null>(null);
  const [noteHeight, setNoteHeight] = useState(FIRST_GUESS_PX);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [glides, setGlides] = useState(false);
  const step = shown[index];
  const isPlaced = lit !== null;

  useDialog(true, onClose, note);

  // after `useDialog` has focused the note's first control, on the frame that follows
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => primary.current?.focus());
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  // once the first placing has been painted, later steps glide to their place; the first one is simply there
  useEffect(() => {
    if (!isPlaced || glides) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setGlides(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [isPlaced, glides]);

  // nothing to show: a tour of a page that holds none of its parts ends at once
  useEffect(() => {
    if (shown.length === 0) onClose();
  }, [shown, onClose]);

  const measure = useCallback(() => {
    const part = step?.find() ?? null;
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    setLit(part ? litBox(part.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }) : null);
  }, [step]);

  // bring the step's part into view, then follow it through every scroll and resize
  useLayoutEffect(() => {
    step?.find()?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure, reduce]);

  useLayoutEffect(() => {
    const height = note.current?.offsetHeight ?? 0;
    if (height > 0 && height !== noteHeight) setNoteHeight(height);
  }, [index, viewport.width, noteHeight]);

  if (!step) return null;

  const isLast = index === shown.length - 1;
  const placed: CSSProperties =
    lit && viewport.width > 0
      ? placeNote(lit, viewport, noteHeight, pageDirection())
      : { position: 'fixed', insetInline: 16, bottom: 16 };

  return (
    <Portal>
      <div className="no-print fixed inset-0 z-[70]">
        {/* takes every click meant for the page under the tour */}
        <div aria-hidden className="absolute inset-0" />
        {/* two elements, keyed apart: the light is born at its place, never grown out of the plain dimming */}
        {lit ? (
          <div
            key="light"
            aria-hidden
            style={{ top: lit.top, left: lit.left, width: lit.width, height: lit.height }}
            className={cn(
              'pointer-events-none absolute rounded-card shadow-[0_0_0_200vmax_theme(colors.ink.900/0.55)] ring-2 ring-white/80',
              glides && `transition-[top,left,width,height] ${GLIDE}`,
            )}
          />
        ) : (
          <div key="dim" aria-hidden className="absolute inset-0 bg-ink-900/55" />
        )}
        <motion.div
          ref={note}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={bodyId}
          style={placed}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={T.swap}
          className={cn('sheet rounded-card p-5 shadow-pop', glides && `transition-[top,left] ${GLIDE}`)}
        >
          <div aria-live="polite">
            <p className="eyebrow">
              {t('tour.label')} · <span className="tnum">{t('tour.step', { n: index + 1, total: shown.length })}</span>
            </p>
            <h2 id={titleId} className="mt-1.5 text-sub font-semibold text-ink-900">
              {step.title}
            </h2>
            <p id={bodyId} className="mt-1.5 text-body leading-relaxed text-ink-700">
              {step.body}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" className="-ms-3" onClick={onClose}>
              {t('tour.skip')}
            </Button>
            <span className="ms-auto flex items-center gap-2">
              {index > 0 ? (
                <Button size="sm" onClick={() => setIndex(index - 1)}>
                  {t('tour.back')}
                </Button>
              ) : null}
              <Button ref={primary} size="sm" variant="solid" onClick={() => (isLast ? onClose() : setIndex(index + 1))}>
                {isLast ? t('tour.done') : t('tour.next')}
              </Button>
            </span>
          </div>
        </motion.div>
      </div>
    </Portal>
  );
}
