'use client';

/**
 * ── An action that waits five seconds before it is done (ADR-124) ────────────
 *
 * Kokonut UI's Undo Button (`kokonutui.com/docs/buttons/undo-button`, MIT, by @dorianbaffier), rebuilt with what the
 * product already uses and its timing kept: pressed, the capsule grows into "Removed | Undo 5" while an outline drains
 * round it for five seconds; a second press, or Ctrl+Z (⌘Z on a Mac) anywhere but a text field, takes it back; a
 * pointer resting on it, or the tab being hidden, holds the clock, so nobody loses the chance while reading. Only when
 * the five seconds run out is the server asked (`onCommit`). The owner's word of 2026-11-18: every action that removes
 * or cancels something waits like this, so a wrong press costs nothing. A request that never came back gives the
 * button back and says so: whether it was done is not known, and "done" is never claimed for it.
 *
 * If the page that holds it goes away while it waits, the action is done then, as it would have been; a tab closed
 * while it waits is asked first ("this page has an action waiting"). A button inside a question takes its "no" through
 * `ref`, and one that goes with a window the person closes drops its wait (`dropsOnLeave`): closing is a "no" there.
 */

import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from 'react';

import { cn } from '@/lib/cn';
import { reportTrouble } from '@/lib/observability/client';
import { useT } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const STROKE = 1.5;
const APPLE = /Mac|iPhone|iPad/;
const WAIT_MS = 5000;

type Phase = 'idle' | 'pending' | 'done';

/** What the "no" beside an armed button holds: it takes the wait back before the question closes. */
export type UndoHandle = { undo: () => void };

/** The work, done now: true or false as it answered, null when no answer came at all. */
async function workAnswered(work: () => Promise<boolean | undefined>): Promise<boolean | null> {
  try {
    return Boolean(await work());
  } catch (error) {
    reportTrouble('action.unanswered', error, { action: 'undo', online: navigator.onLine });
    return null;
  }
}

/** A capsule's outline from its top centre, clockwise, so the countdown drains back to where it began. */
function pillPath(width: number, height: number): string {
  const s = STROKE / 2;
  const r = height / 2 - s;
  const left = s + r;
  const right = width - s - r;
  return `M ${width / 2} ${s} H ${right} A ${r} ${r} 0 0 1 ${right} ${height - s} H ${left} A ${r} ${r} 0 0 1 ${left} ${s} Z`;
}

const isEditable = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function UndoButton({
  label,
  doneLabel,
  icon,
  context,
  tone = 'default',
  disabled = false,
  dropsOnLeave = false,
  ref,
  onCommit,
}: {
  /** what it does: "Remove" */
  label: string;
  /** the same, done: "Removed" */
  doneLabel: string;
  icon: IconName;
  /** what it acts on, said to a screen reader after the label ("— Nour") */
  context?: string;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  dropsOnLeave?: boolean;
  ref?: Ref<UndoHandle>;
  /** called once the wait runs out without an undo: the real work, answering whether it was done */
  onCommit: () => Promise<boolean | undefined>;
}) {
  const t = useT();
  const reduce = useReduce();
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(WAIT_MS / 1000);
  const [width, setWidth] = useState<number>();
  const [mac, setMac] = useState(false);
  const [lost, setLost] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const hovered = useRef(false);
  const elapsed = useRef(0);
  const remaining = useRef(1);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  useEffect(() => setMac(APPLE.test(navigator.platform)), []);

  // the capsule's width follows its words, so it grows into "Removed | Undo 5" instead of jumping
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const watch = new ResizeObserver(() => setWidth(content.offsetWidth + 2));
    watch.observe(content);
    return () => watch.disconnect();
  }, []);

  // dashes in real lengths: Chrome scales `pathLength` unevenly once the path changes size
  const paint = useCallback(() => {
    const path = pathRef.current;
    if (!path) return;
    const length = path.getTotalLength();
    path.style.strokeDasharray = `${length * remaining.current} ${length}`;
  }, []);

  // the outline stays on the capsule while its width animates
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    const watch = new ResizeObserver(() => {
      pathRef.current?.setAttribute('d', pillPath(button.offsetWidth, button.offsetHeight));
      paint();
    });
    watch.observe(button);
    return () => watch.disconnect();
  }, [paint]);

  // the ref first: a press that also takes the button away is drawn once, and the leaving below reads it
  const undo = useCallback(() => {
    phaseRef.current = 'idle';
    setPhase('idle');
  }, []);
  useImperativeHandle(ref, () => ({ undo }), [undo]);
  const dropsRef = useRef(dropsOnLeave);
  dropsRef.current = dropsOnLeave;

  useEffect(() => {
    if (phase !== 'pending') return;
    elapsed.current = 0;
    remaining.current = 1;
    paint();
    setSeconds(WAIT_MS / 1000);
    let frame = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      if (!(hovered.current || document.hidden)) elapsed.current += now - last;
      last = now;
      const left = Math.max(0, WAIT_MS - elapsed.current);
      remaining.current = left / WAIT_MS;
      paint();
      setSeconds(Math.ceil(left / 1000));
      if (left === 0) {
        setPhase('done');
        // refused, or lost on the way: the button is there to be pressed again
        void workAnswered(commitRef.current).then((done) => {
          if (done) return;
          setPhase('idle');
          setLost(done === null);
        });
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z' && !isEditable(event.target)) {
        event.preventDefault();
        undo();
      }
    };
    const onLeave = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [phase, paint, undo]);

  // the page went away while it waited: the action is done, as it would have been, unless leaving means "no"
  useEffect(
    () => () => {
      if (phaseRef.current === 'pending' && !dropsRef.current) void workAnswered(commitRef.current);
    },
    [],
  );

  const onClick = (): void => {
    if (disabled) return;
    if (phase === 'idle') {
      setLost(false);
      setPhase('pending');
    } else if (phase === 'pending') undo();
  };
  const hover = (event: PointerEvent, value: boolean): void => {
    if (event.pointerType === 'mouse') hovered.current = value;
  };

  const swap = reduce ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT };
  const key = mac ? '⌘Z' : 'Ctrl Z';
  const name = {
    idle: label,
    pending: t('undo.pending', { done: doneLabel, n: seconds }),
    done: doneLabel,
  }[phase];

  return (
    <>
      <span className="relative inline-flex shrink-0">
        <motion.button
          ref={buttonRef}
          type="button"
          aria-disabled={phase === 'done' || disabled || undefined}
          aria-label={context ? `${name} — ${context}` : name}
          initial={false}
          animate={{ width: width ?? 'auto' }}
          transition={swap}
          onClick={onClick}
          onPointerEnter={(event) => hover(event, true)}
          onPointerLeave={(event) => hover(event, false)}
          className={cn(
            'relative inline-flex h-[30px] select-none items-center justify-center overflow-hidden whitespace-nowrap rounded-full border text-sm font-medium outline-none transition-[background-color,border-color,color] duration-150 ease-brand focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:ring-offset-2',
            phase === 'done'
              ? 'cursor-default border-ink-150 bg-ink-50 text-ink-600'
              : tone === 'danger'
                ? 'border-critical-line bg-white text-critical-ink hover:bg-critical-wash'
                : 'border-ink-200 bg-white text-ink-800 hover:border-ink-300 hover:text-ink-900',
            disabled && 'cursor-not-allowed opacity-50',
          )}
        >
          <span ref={contentRef} className="inline-flex px-3">
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={phase}
                initial={{ opacity: 0, y: 8, filter: 'blur(2px)' }}
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                exit={{ opacity: 0, y: -8, filter: 'blur(2px)' }}
                transition={swap}
                className="inline-flex items-center gap-1.5"
              >
                {phase === 'idle' ? (
                  <>
                    <Icon name={icon} size={13} />
                    {label}
                  </>
                ) : null}
                {phase === 'pending' ? (
                  <>
                    <span className="text-ink-600">{doneLabel}</span>
                    <span aria-hidden className="h-3.5 w-px bg-ink-200" />
                    <Icon name="history" size={13} className="text-ink-800" />
                    <span className="text-ink-900">{t('undo.undo')}</span>
                    <Countdown value={seconds} reduce={reduce} />
                    <kbd className="hidden rounded-sm border border-ink-200 px-1 font-sans text-xs text-ink-600 sm:inline">{key}</kbd>
                  </>
                ) : null}
                {phase === 'done' ? (
                  <>
                    <Icon name="check" size={13} />
                    {doneLabel}
                  </>
                ) : null}
              </motion.span>
            </AnimatePresence>
          </span>
        </motion.button>
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
          <motion.path
            ref={pathRef}
            fill="none"
            strokeLinecap="round"
            strokeWidth={STROKE}
            className="stroke-ink-900"
            initial={false}
            animate={{ opacity: phase === 'pending' ? 1 : 0 }}
            transition={{ duration: phase === 'pending' ? 0.15 : 0.2 }}
          />
        </svg>
        <span aria-live="polite" className="sr-only">
          {phase === 'pending' ? t('undo.hint', { done: doneLabel, key: mac ? 'Command Z' : 'Control Z' }) : phase === 'done' ? doneLabel : ''}
        </span>
      </span>
      {lost ? (
        <p role="alert" className="w-full basis-full text-xs leading-relaxed text-critical-ink">
          {t('err.unanswered')}
        </p>
      ) : null}
    </>
  );
}

function Countdown({ value, reduce }: { value: number; reduce: boolean }) {
  return (
    <span className="relative inline-flex h-5 min-w-[1ch] justify-center overflow-hidden tabular-nums text-ink-600">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={value}
          className="leading-5"
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -10, opacity: 0 }}
          transition={reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
