'use client';

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import Image from 'next/image';
import { useEffect, useRef, useState, type DragEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { duration, fileSize } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { SPRING, springOf } from '@/lib/motion';
import { reportTrouble } from '@/lib/observability/client';
import { PLATFORMS } from '@/lib/platforms/brand';
import { useLocale, useT } from '@/lib/prefs';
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
import { ArchiveIcon, CloudIcon, ComputerIcon, PhoneIcon } from './source-icons';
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

const ROLL = springOf(340, 26);
const DROP = springOf(300, 23);
const ROW_IN = springOf(300, 24);
const LEAD = springOf(620, 36);
const TRAIL = springOf(200, 20);
const TICK = springOf(260, 26);
const TURN = springOf(300, 18);
const ROW = 58;
const PAD = 6;

const WAY_WORDS = {
  automatic: { face: 'lts.field.way.automatic.face', name: 'lts.field.way.automatic.name', body: 'lts.field.way.automatic.body' },
  upload: { face: 'lts.field.way.upload.face', name: 'lts.field.way.upload.name', body: 'lts.field.way.upload.body' },
  'cloud-folder': { face: 'lts.field.way.cloud.face', name: 'lts.field.way.cloud.name', body: 'lts.field.way.cloud.body' },
  takeout: { face: 'lts.field.way.takeout.face', name: 'lts.field.way.takeout.name', body: 'lts.field.way.takeout.body' },
} as const satisfies Record<DoorId, Readonly<Record<'face' | 'name' | 'body', MessageKey>>>;

/** What a phone says of the upload instead: there the file is on the phone, and nothing can be dropped. */
const PHONE_WORDS = {
  face: 'lts.field.way.phone.face',
  name: 'lts.field.way.phone.name',
  body: 'lts.field.way.phone.body',
  line: 'lts.field.way.phone.line',
} as const;

const CLOUD_SERVICES = ['OneDrive', 'Dropbox', 'Google Drive'] as const;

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

function WayIcon({ id }: { id: DoorId }) {
  if (id === 'automatic') {
    const brand = PLATFORMS.youtube;
    return <Image src={brand.logo} alt="" aria-hidden width={brand.width} height={brand.height} unoptimized className="h-auto w-[34px] shrink-0" />;
  }
  if (id === 'upload') {
    return (
      <>
        <span className="max-sm:hidden">
          <ComputerIcon />
        </span>
        <span className="sm:hidden">
          <PhoneIcon />
        </span>
      </>
    );
  }
  return id === 'cloud-folder' ? <CloudIcon /> : <ArchiveIcon />;
}

/** One thing rolling up out of its window as the next one rolls in under it. */
function Rolling({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const reduce = useReduce();
  return (
    <AnimatePresence initial={false}>
      <motion.span
        key={id}
        aria-hidden
        className={cn('[grid-area:1/1]', className)}
        initial={reduce ? false : { y: '110%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: '-110%', opacity: 0 }}
        transition={ROLL}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/** Words that differ on a phone, chosen by the window's width so the server and the browser agree. */
function Said({ wide, phone }: { wide: string; phone: string | null }) {
  if (phone === null) return wide;
  return (
    <>
      <span className="max-sm:hidden">{wide}</span>
      <span className="sm:hidden">{phone}</span>
    </>
  );
}

/** The button inside the field: 44 high, hugging the field's corner. */
const INNER_BUTTON =
  'inline-flex h-11 shrink-0 items-center gap-2 rounded-md border px-4 text-body font-semibold outline-none transition-[background-color,border-color,transform] duration-150 ease-brand focus-visible:ring-2 focus-visible:ring-brand-500/30';
const INNER_LIVE = 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-300 hover:bg-brand-100 active:scale-[0.97]';
const INNER_LOCKED = 'cursor-not-allowed border-ink-200 bg-ink-50 text-ink-500';

/** What the field holds: the faces that roll, a way's own row, or a video. */
type Held = DoorId | 'idle' | 'video';

export function Holds({
  holds,
  shown,
  view,
  sample,
  noChannel,
  onShow,
  onFile,
  onArchive,
  onChannel,
  onRemove,
}: {
  holds: Held;
  shown: DoorId;
  view: FieldState;
  sample: SampleVideo | null;
  noChannel: boolean;
  onShow: () => void;
  onFile: () => void;
  onArchive: () => void;
  onChannel: () => void;
  onRemove: () => void;
}) {
  if (holds === 'idle') return <Faces shown={shown} onPress={shown === 'upload' && !noChannel ? onFile : onShow} />;
  if (holds === 'video') return <Video view={view} sample={sample} onRemove={onRemove} />;
  if (holds === 'cloud-folder') return <CloudRow />;
  return <WayRow way={holds} noChannel={noChannel} onPress={holds === 'automatic' ? onChannel : holds === 'takeout' ? onArchive : onFile} />;
}

/** The faces that roll until a way is chosen. A pointer's shortcut: a keyboard and a screen reader use the chooser. */
function Faces({ shown, onPress }: { shown: DoorId; onPress: () => void }) {
  const t = useT();
  return (
    <button type="button" tabIndex={-1} aria-hidden onClick={onPress} className="grid h-full w-full items-center overflow-hidden pe-3 text-start outline-none">
      <Rolling id={shown} className="flex items-center gap-2.5">
        <span className="line-clamp-2 min-w-0 text-body leading-tight text-ink-700 [@container(min-width:330px)]:line-clamp-1 [@container(min-width:330px)]:text-sub">
          <Said wide={t(WAY_WORDS[shown].face)} phone={shown === 'upload' ? t(PHONE_WORDS.face) : null} />
        </span>
        <DoorSoonBadge id={shown} />
      </Rolling>
    </button>
  );
}

/** A way's own line and button; an unbuilt way's are shown locked (ADR-058). */
function WayRow({ way, noChannel, onPress }: { way: Exclude<DoorId, 'cloud-folder'>; noChannel: boolean; onPress: () => void }) {
  const t = useT();
  const built = useDoorOpen()(way);
  const live = built && !noChannel;
  const line = way === 'upload' ? 'lts.field.drop' : way === 'takeout' ? 'lts.field.archiveDrop' : 'lts.field.channelLine';
  const action = way === 'upload' ? 'lts.field.file' : way === 'takeout' ? 'lts.field.archive' : 'lts.field.channel';
  return (
    <div className="flex h-full items-center gap-3 pe-1.5">
      {/* a narrow field keeps the badge and the button: the words are in the list the way was picked from */}
      <span
        className={cn(
          'line-clamp-2 min-w-0 flex-1 text-body leading-tight text-ink-600 [@container(min-width:330px)]:line-clamp-1 [@container(min-width:330px)]:text-sub',
          !built && 'hidden [@container(min-width:400px)]:block [@container(min-width:400px)]:truncate',
        )}
      >
        {/* a phone has nothing to drop: it says which file the button is for */}
        <Said wide={t(line)} phone={way === 'upload' ? t(PHONE_WORDS.line) : way === 'takeout' ? t('lts.field.archivePhone') : null} />
      </span>
      <DoorSoonBadge id={way} className="me-auto [@container(min-width:400px)]:me-0" />
      <motion.button
        type="button"
        aria-disabled={!live || undefined}
        onClick={live ? onPress : undefined}
        initial={{ opacity: 0, scaleX: 0.72, x: 18 }}
        animate={{ opacity: 1, scaleX: 1, x: 0 }}
        transition={SPRING.morph}
        className={cn(INNER_BUTTON, live ? INNER_LIVE : INNER_LOCKED)}
      >
        <Icon name={way === 'automatic' ? 'play' : 'upload'} size={15} strokeWidth={2} />
        {t(action)}
      </motion.button>
    </div>
  );
}

/** The cloud services, by name: each locked until the way is built. A narrow field says them as one line. */
function CloudRow() {
  const t = useT();
  return (
    <div role="group" aria-label={t('lts.field.cloudRow')} className="flex h-full items-center gap-2 pe-1.5">
      <span className="line-clamp-2 min-w-0 flex-1 text-body leading-tight text-ink-600 [@container(min-width:420px)]:hidden">{t(WAY_WORDS['cloud-folder'].body)}</span>
      {CLOUD_SERVICES.map((service, index) => (
        <motion.button
          key={service}
          type="button"
          aria-disabled
          initial={{ opacity: 0, scale: 0.86, x: -6 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          transition={{ ...SPRING.settle, delay: 0.05 + index * 0.06 }}
          className={cn(INNER_BUTTON, 'hidden cursor-not-allowed border-ink-200 bg-white px-3 font-medium text-ink-700 [@container(min-width:420px)]:inline-flex')}
        >
          <bdi>{service}</bdi>
        </motion.button>
      ))}
      <DoorSoonBadge id="cloud-folder" className="ms-auto" />
    </div>
  );
}

/** A file being looked for, the video it was found to be, one picked from the channel, or the sample. */
function Video({ view, sample, onRemove }: { view: FieldState; sample: SampleVideo | null; onRemove: () => void }) {
  const t = useT();
  const locale = useLocale();
  const found = view.kind === 'found' ? view : null;
  const picked = view.kind === 'picked' ? view.video : null;
  const offered = view.kind === 'sample' ? sample : null;
  const title = picked
    ? picked.title || t('lts.channel.untitled')
    : found
      ? found.video.title || found.facts.name
      : offered
        ? offered.title || offered.fileName
        : view.kind === 'looking'
          ? view.name
          : '';
  const picture = (found?.video ?? picked ?? offered)?.picture ?? null;
  const settled = found !== null || picked !== null || offered !== null;
  const seconds = picked ? picked.seconds : found && found.facts.durationMs !== null ? found.facts.durationMs / 1000 : null;
  const remove = t(picked ? 'lts.field.removePicked' : 'lts.field.remove');
  return (
    <div className="flex h-full items-center gap-3 pe-1.5">
      <span className="relative h-10 w-[60px] shrink-0 overflow-hidden rounded-sm bg-ink-100 outline outline-1 -outline-offset-1 outline-black/10 [@container(max-width:300px)]:hidden">
        <motion.span className="absolute inset-0 grid place-items-center text-ink-500" initial={false} animate={{ opacity: settled ? 1 : 0, scale: settled ? 1 : 1.08 }} transition={SPRING.settle}>
          {picture ? <Image src={picture} alt="" fill unoptimized className="object-cover" /> : <Icon name="film" size={16} />}
        </motion.span>
      </span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="align-page block truncate text-body font-semibold text-ink-900">
          {title}
        </span>
        <span className="tnum flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-ink-600">
          {settled ? (
            <motion.span initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING.pop} className="inline-flex min-w-0 items-center gap-1 font-medium text-success-ink">
              <Icon name="check" size={12} strokeWidth={2.6} className="shrink-0" />
              <span className="truncate">{t(offered ? 'lts.field.sample' : picked ? 'lts.field.picked' : 'lts.field.found')}</span>
            </motion.span>
          ) : (
            <span className="truncate">{t('lts.field.looking')}</span>
          )}
          {seconds !== null ? (
            <>
              <span aria-hidden>·</span>
              <bdi dir="ltr">{duration(seconds)}</bdi>
            </>
          ) : null}
          {found ? (
            <span className="hidden items-center gap-1.5 [@container(min-width:360px)]:inline-flex">
              <span aria-hidden>·</span>
              <bdi>{fileSize(found.facts.sizeBytes, locale)}</bdi>
            </span>
          ) : null}
        </span>
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={remove}
        title={remove}
        className="grid size-10 shrink-0 place-items-center rounded-md text-ink-500 outline-none transition-[background-color,color] duration-150 hover:bg-ink-100 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-500/30"
      >
        <Icon name="close" size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
