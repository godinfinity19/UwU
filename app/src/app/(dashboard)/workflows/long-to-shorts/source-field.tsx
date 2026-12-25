'use client';

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type DragEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { SPRING, springOf } from '@/lib/motion';
import { reportTrouble } from '@/lib/observability/client';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { doorsFor, firstBuiltDoor } from '@/lib/templates/content-repost/automatic';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';
import { useReduce } from '@/components/motion/reduce';
import { usePlatformCycle } from '@/components/platforms/PlatformTheme';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import {
  IDLE,
  SAMPLE_STATE,
  afterSample,
  controlOf,
  isSettled,
  readyOf,
  searchFor,
  sentenceOf,
  takesFile,
  wayOf,
  type FieldReady,
  type FieldState,
  type Find,
  type Made,
} from './source-field-model';
import { ArchiveInput, areArchives, OpenTakeout } from './takeout/field-face';
import { Holds, PHONE_WORDS, Rolling, Said, WayIcon, WAY_WORDS, type Held } from './source-field-faces';
import { mayTurn, nextFace, restsOnChoice, type TurnState } from './way-picker-model';

/**
 * ── The one field a video comes in by (ADR-173; the owner's design, 2026-12-23) ─
 *
 * Its start is the chooser: the icon of the way shown and a small arrow under it. Until it is used, the icon and its
 * words roll through the ways on the page's own clock. Choosing a way changes what the field holds: a file button, the
 * cloud services, an archive button. A file is looked for on the owner's channel as soon as it arrives. The frame keeps
 * its place and its height, and the sentence above it sits in a slot of its own, so nothing below moves. It sizes by
 * its own width, not the window's. `data-way-face` names the way the face shows, for the browser gate.
 */

const DROP = springOf(300, 23);
const ROW_IN = springOf(300, 24);
const LEAD = springOf(620, 36);
const TRAIL = springOf(200, 20);
const TICK = springOf(260, 26);
const TURN = springOf(300, 18);
const ROW = 58;
const PAD = 6;

/** Where the tour finds the field and its button. */
export const FIELD_PARTS = { field: 'lts-field', go: 'lts-go' } as const;

/** Hands the field to the keyboard: its chooser, the one control it always holds. */
export function focusField(): void {
  document.querySelector<HTMLElement>(`[data-tour="${FIELD_PARTS.field}"] [role="combobox"]`)?.focus();
}

export type SampleVideo = { readonly title: string; readonly picture: string | null; readonly fileName: string };

export type SourceFieldProps = {
  /** whether the person is in the countries the automatic way is for */
  readonly inside: boolean;
  /** no channel is connected to find a file on */
  readonly noChannel: boolean;
  /** a video already on the server, offered to start on without a file */
  readonly sample: SampleVideo | null;
  readonly find: Find;
  /** what a start would make, for the sentence */
  readonly made: Made;
  /** a refused start */
  readonly failure: Failure | null;
  /** what mends that failure */
  readonly cure?: ReactNode;
  readonly busy: boolean;
  /** told each time what there is to start on changes */
  readonly onReady: (ready: FieldReady | null) => void;
  readonly onProcess: () => void;
  readonly onCustomise: () => void;
  readonly onChannel: () => void;
  readonly onConnect: () => void;
  readonly onSampleRemoved: () => void;
  /** the zip files of a Google Takeout export, chosen or dropped, where that way is open */
  readonly onArchive: (files: File[]) => void;
  /** the design preview only: the state to open on */
  readonly initial?: FieldState;
};

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

export function SourceField(props: SourceFieldProps) {
  const { inside, noChannel, sample, find, made, failure, cure, busy, onReady, initial } = props;
  const t = useT();
  const reduce = useReduce();
  const ways = doorsFor(inside);
  const { current, moving } = usePlatformCycle();
  const own = useSteadyId();
  const listId = `${own}-list`;
  const optionId = (index: number): string => `${own}-option-${index}`;

  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const archives = useRef<HTMLInputElement>(null);
  const isOpen = useDoorOpen();
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<AbortController | null>(null);

  const hasSample = sample !== null;
  const [state, setState] = useState<FieldState>(() => initial ?? (hasSample ? SAMPLE_STATE : IDLE));
  // a sample that has just gone is gone at once, before the effect below has said so
  const view = state.kind === 'sample' && !hasSample ? IDLE : state;

  const [choice, setChoice] = useState<DoorId | null>(null);
  const [at, setAt] = useState(() => Math.max(0, ways.indexOf(firstBuiltDoor(inside))));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [lifted, setLifted] = useState(false);

  useEffect(() => setState((was) => afterSample(was, hasSample)), [hasSample]);
  const report = useRef(onReady);
  useEffect(() => {
    report.current = onReady;
  });
  useEffect(() => report.current(readyOf(view)), [view]);
  useEffect(() => () => search.current?.abort(), []);

  const held = wayOf(view);
  const resting = held ?? choice ?? firstBuiltDoor(inside);
  const turnState: TurnState = { touched: held !== null || choice !== null || open, focused, hovered, onScreen, moving };
  const turning = mayTurn(turnState);
  const shown: DoorId = open ? (held ?? choice ?? ways[at] ?? resting) : restsOnChoice(turnState) ? resting : (ways[at] ?? resting);
  const takes = !noChannel && (takesFile(resting) || (resting === 'takeout' && isOpen('takeout')));

  // one beat of the page's clock, at most one turn; a beat that passes while the face holds is not made up later
  const beat = useRef(current);
  useEffect(() => {
    if (beat.current === current) return;
    beat.current = current;
    if (turning) setAt((was) => nextFace(was, ways.length));
  }, [current, turning, ways.length]);

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return;
    // the last entry is the newest one
    const observer = new IntersectionObserver((entries) => setOnScreen(entries[entries.length - 1]?.isIntersecting ?? true));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent): void => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  // the list hangs past the field's band, and the next band is a pane painted after it: while the list is there,
  // this band stands above that one
  useEffect(() => {
    const band = lifted ? root.current?.closest<HTMLElement>('.surface-paper') : null;
    if (!band) return;
    band.style.position = 'relative';
    band.style.zIndex = '30';
    // an empty value takes the property off again
    return () => {
      band.style.position = '';
      band.style.zIndex = '';
    };
  }, [lifted]);

  // the highlight's two edges, as SpringSelect moves them
  const top = useMotionValue(PAD);
  const bottom = useMotionValue(PAD + ROW);
  const highlight = useTransform([top, bottom], ([a = 0, b = 0]: number[]) => Math.max(ROW - 18, b - a));
  const moveTo = (index: number, snap = false): void => {
    if (index < 0 || index >= ways.length) return;
    const next = PAD + index * ROW;
    if (snap || reduce) {
      top.jump(next);
      bottom.jump(next + ROW);
    } else {
      const down = index > active;
      animate(top, next, down ? TRAIL : LEAD);
      animate(bottom, next + ROW, down ? LEAD : TRAIL);
    }
    setActive(index);
  };

  const show = (): void => {
    moveTo(Math.max(ways.indexOf(shown), 0), true);
    setOpen(true);
    setLifted(true);
    // near the window's end the page follows, so the last way is never out of sight
    window.setTimeout(() => list.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }), 120);
  };
  const release = (): void => {
    search.current?.abort();
    setState(IDLE);
  };
  const pick = (index: number): void => {
    const picked = ways[index];
    if (!picked) return;
    setChoice(picked);
    setOpen(false);
    // choosing a way puts the sample down, and another way than the one that holds a video puts that one down
    if (view.kind === 'sample') {
      props.onSampleRemoved();
      release();
    } else if (picked !== held) release();
  };
  const take = (file: File): void => {
    search.current?.abort();
    const control = new AbortController();
    search.current = control;
    setChoice('upload');
    setOpen(false);
    setState({ kind: 'looking', name: file.name });
    void searchFor(file, find, {
      signal: control.signal,
      sleep: wait,
      troubled: (error, { why, asked }) => reportTrouble('source.find', error, { why, asked, online: navigator.onLine }),
    }).then((next) => {
      if (next && !control.signal.aborted) setState(next);
    });
  };
  const openFiles = (): void => {
    setChoice('upload');
    setOpen(false);
    input.current?.click();
  };

  const openArchives = (): void => {
    setChoice('takeout');
    setOpen(false);
    archives.current?.click();
  };
  const takeArchives = (files: File[]): void => {
    release();
    setChoice('takeout');
    setOpen(false);
    props.onArchive(files);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const step = (by: number): void => {
      event.preventDefault();
      if (!open) show();
      else moveTo(Math.min(ways.length - 1, Math.max(0, active + by)));
    };
    if (event.key === 'ArrowDown') step(1);
    else if (event.key === 'ArrowUp') step(-1);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) pick(active);
      else show();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Tab') setOpen(false);
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer.types.includes('Files')) return;
    // taken or not, the browser must not open the file in place of the page
    event.preventDefault();
    event.dataTransfer.dropEffect = takes ? 'copy' : 'none';
    setDragging(takes);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    const [file] = files;
    if (!file || noChannel) return;
    // on its own face the way takes whatever is dropped, and says why it cannot be read
    if (isOpen('takeout') && (resting === 'takeout' || areArchives(files))) takeArchives(files);
    else if (takes) take(file);
  };

  const holds: Held = view.kind === 'idle' ? (choice ?? 'idle') : view.kind === 'refused' ? 'upload' : 'video';
  const ready = isSettled(view);
  const archive = holds === 'takeout' && isOpen('takeout');
  const words = sentenceOf({ state: view, failure, inside, noChannel, made, archive });
  const control = controlOf({ state: view, noChannel, cured: cure !== undefined && cure !== null && cure !== false, archive });
  // a cure can be a whole paragraph, and the way to Google Takeout is a long button: on a narrow field they stack
  const stacks = control === 'cure' || control === 'takeout';

  return (
    // the drop is taken on the whole of it: a file let go over the sentence or the button would open in place of the page
    <div
      data-tour={FIELD_PARTS.field}
      className={cn('relative flex w-full min-w-0 flex-col gap-2 [container-type:inline-size]', lifted && 'z-30')}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {/* one slot, as tall as its longest sentences, so nothing below moves as they change */}
      <div
        className={cn(
          'flex min-h-[80px] [@container(min-width:520px)]:min-h-[56px]',
          stacks
            ? 'flex-col items-start justify-center gap-1 [@container(min-width:520px)]:flex-row [@container(min-width:520px)]:items-center [@container(min-width:520px)]:justify-between [@container(min-width:520px)]:gap-3'
            : 'items-center justify-between gap-3',
        )}
      >
        <p role="status" className={cn('min-w-0 text-body leading-snug', words.failed ? 'text-critical-ink' : 'text-ink-700')}>
          {t(words.key, words.params)}
        </p>
        {control ? (
          <div className={control === 'cure' ? 'min-w-0 max-w-full [@container(min-width:520px)]:max-w-[50%]' : 'shrink-0'}>
            {control === 'cure' ? (
              cure
            ) : control === 'takeout' ? (
              <OpenTakeout />
            ) : (
              <Button type="button" variant="paper" size="sm" onClick={control === 'customise' ? props.onCustomise : props.onConnect}>
                {t(control === 'customise' ? 'lts.customise' : 'lts.field.connect')}
              </Button>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 [@container(min-width:520px)]:flex-row">
        <div
          ref={root}
          data-way-face={shown}
          className="relative min-w-0 flex-1"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={onBlur}
        >
          <div
            className={cn(
              'flex h-14 items-center rounded-in border bg-white text-ink-900 transition-[border-color,box-shadow] duration-150 ease-brand',
              dragging ? 'border-brand-500 ring-2 ring-brand-500/20' : open ? 'border-ink-300' : 'border-ink-200 hover:border-ink-300',
            )}
          >
            <button
              type="button"
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-controls={listId}
              aria-activedescendant={open ? optionId(active) : undefined}
              aria-label={t('lts.field.choose')}
              onClick={() => (open ? setOpen(false) : show())}
              onKeyDown={onKeyDown}
              className="group grid h-full w-16 shrink-0 place-items-center rounded-s-in outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              {/* the combobox's value: the chosen way only, never the faces that pass */}
              <span className="sr-only">
                <Said wide={t(WAY_WORDS[resting].name)} phone={resting === 'upload' ? t(PHONE_WORDS.name) : null} />
              </span>
              <span aria-hidden className="flex flex-col items-center gap-0.5 pt-1 transition-transform duration-150 ease-brand group-active:scale-[0.95]">
                <span className="grid h-6 w-10 place-items-center overflow-hidden">
                  <Rolling id={shown} className="grid place-items-center">
                    <WayIcon id={shown} />
                  </Rolling>
                </span>
                <motion.span animate={{ rotate: open ? 180 : 0 }} transition={reduce ? { duration: 0 } : TURN} className="grid text-ink-500 group-hover:text-ink-800">
                  <Icon name="chevron-down" size={11} strokeWidth={2.2} />
                </motion.span>
              </span>
            </button>

            <div className="relative h-full min-w-0 flex-1 overflow-hidden rounded-e-in [container-type:inline-size]">
              <AnimatePresence initial={false}>
                <motion.div
                  key={holds}
                  className="absolute inset-0"
                  initial={reduce ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -12, transition: { duration: 0.16 } }}
                  transition={SPRING.settle}
                >
                  <Holds
                    holds={holds}
                    shown={shown}
                    view={view}
                    sample={sample}
                    noChannel={noChannel}
                    onShow={show}
                    onFile={openFiles}
                    onArchive={openArchives}
                    onChannel={props.onChannel}
                    onRemove={view.kind === 'sample' ? props.onSampleRemoved : release}
                  />
                </motion.div>
              </AnimatePresence>
            </div>
            <input
              ref={input}
              type="file"
              accept="video/*"
              tabIndex={-1}
              aria-hidden
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                // emptied, so choosing the same file again is a change
                event.target.value = '';
                if (file && !noChannel) take(file);
              }}
            />
            {isOpen('takeout') ? <ArchiveInput ref={archives} onFiles={(files) => !noChannel && takeArchives(files)} /> : null}
          </div>

          <motion.div
            initial={false}
            animate={{ height: open ? ways.length * ROW + PAD * 2 + 10 : 0, opacity: open ? 1 : 0 }}
            transition={reduce ? { duration: 0 } : { height: DROP, opacity: springOf(400, 34) }}
            onAnimationComplete={() => {
              if (!open) setLifted(false);
            }}
            className={cn('absolute inset-x-0 top-full z-30 overflow-hidden [@container(min-width:520px)]:max-w-md', !open && 'pointer-events-none')}
            aria-hidden={!open || undefined}
          >
            <div ref={list} className="relative mb-0.5 mt-2 rounded-in border border-ink-150 bg-white shadow-card" style={{ padding: PAD }}>
              <motion.div aria-hidden className="pointer-events-none absolute inset-x-1.5 rounded-md bg-ink-100" style={{ top, height: highlight }} />
              <ul id={listId} role="listbox" aria-label={t('lts.field.choose')} className="relative">
                {ways.map((id, index) => (
                  <motion.li
                    key={id}
                    id={optionId(index)}
                    data-way={id}
                    role="option"
                    aria-selected={choice === id}
                    initial={false}
                    animate={open ? { opacity: 1, y: 0 } : { opacity: 0, y: -14 }}
                    transition={reduce ? { duration: 0 } : { ...ROW_IN, delay: open ? 0.05 + index * 0.045 : 0 }}
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => index !== active && moveTo(index)}
                    onClick={() => pick(index)}
                    className="relative flex cursor-pointer items-center gap-3 rounded-md px-3"
                    style={{ height: ROW }}
                  >
                    <span className="grid w-9 shrink-0 place-items-center">
                      <WayIcon id={id} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold text-ink-900">
                        <Said wide={t(WAY_WORDS[id].name)} phone={id === 'upload' ? t(PHONE_WORDS.name) : null} />
                      </span>
                      <span className="line-clamp-2 text-xs leading-tight text-ink-600 [@container(min-width:520px)]:line-clamp-1">
                        <Said wide={t(WAY_WORDS[id].body)} phone={id === 'upload' ? t(PHONE_WORDS.body) : null} />
                      </span>
                    </span>
                    <DoorSoonBadge id={id} />
                    <svg
                      aria-hidden
                      viewBox="0 0 24 24"
                      className={cn('size-4 shrink-0 text-brand-600', choice !== id && 'hidden [@container(min-width:520px)]:invisible [@container(min-width:520px)]:block')}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <motion.path d="M5 12.5 10 17 19 7.5" initial={false} animate={{ pathLength: choice === id ? 1 : 0 }} transition={reduce ? { duration: 0 } : TICK} />
                    </svg>
                  </motion.li>
                ))}
              </ul>
            </div>
          </motion.div>
        </div>

        <Button
          type="button"
          data-tour={FIELD_PARTS.go}
          variant="platform"
          size="xl"
          shape="tile"
          icon="sparkles"
          aria-disabled={!ready || busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => {
            if (ready && !busy) props.onProcess();
          }}
          className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:text-ink-500 aria-disabled:[--edge-face:theme(colors.ink.50)]"
        >
          {t('lts.manual.go')}
        </Button>
      </div>
    </div>
  );
}
