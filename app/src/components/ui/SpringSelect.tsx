'use client';

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { springOf } from '@/lib/motion';
import { useSteadyId } from '@/lib/steady-id';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/*
 * DesignBookmark's Spring Dropdown (`motion-src/spring-dropdown/dropdown.js`), its springs as written there: the
 * list's height drops on a spring with a little overshoot, the rows fall in one after another, the highlight has a
 * stiff leading edge and a soft trailing one so it stretches between rows, a pick draws its check, and the new value
 * rolls up into the field while the old one leaves upward.
 */
const DROP = springOf(300, 23);
const TURN = springOf(300, 18);
const FADE = springOf(400, 34);
const PRESS = springOf(500, 18);
const ROLL = springOf(340, 26);
const ROW_IN = springOf(300, 24);
const TICK = springOf(260, 26);
const LEAD = springOf(620, 36);
const TRAIL = springOf(200, 20);
/** the first row falls in this long after the list starts to open, the next ones a beat apart (seconds) */
const ROWS_START = 0.05;
const ROWS_BEAT = 0.045;
/** how far the field gives under a press before it springs back */
const PRESSED = 0.965;

const ROW = 40;
const PAD = 6;
/** between the field and its list */
const GAP = 8;
/** a longer list scrolls inside the drop */
const MOST_ROWS = 7;
/** letters typed within this long of each other are one search */
const TYPE_AHEAD_MS = 600;

/**
 * A value the list offers; a `disabled` one is shown and said, and cannot be picked. `leading` is a small picture drawn
 * before its words, in the list and in the field once it is chosen (a channel's face); it is decoration, the label
 * names the value. `note` is drawn after its words in the list (a badge).
 */
export type SpringOption<V extends string> = { readonly value: V; readonly label: string; readonly disabled?: boolean; readonly leading?: ReactNode; readonly note?: ReactNode };

type SpringSelectProps<V extends string> = {
  readonly options: readonly SpringOption<V>[];
  /** the chosen value; '' is none (a choice the person has to make, like TikTok's visibility) */
  readonly value?: V | '';
  /** for a form that reads the choice from its fields: where it starts */
  readonly defaultValue?: V;
  readonly onChange?: (next: V) => void;
  /** what the field says while nothing is chosen */
  readonly placeholder?: string;
  /** the form field's name: a hidden input carries the choice */
  readonly name?: string;
  readonly id?: string;
  readonly disabled?: boolean;
  readonly 'aria-label'?: string;
  readonly 'aria-describedby'?: string;
  readonly 'aria-invalid'?: boolean;
  /** values that are addresses or codes read left to right in both languages */
  readonly dir?: 'ltr';
  /**
   * The list floats over what is under it instead of pushing it down: for a field in a toolbar, never inside a sheet
   * that scrolls (there it would be cut at the sheet's edge)
   */
  readonly float?: boolean;
  /** `sm` is a toolbar's 32-high field */
  readonly size?: 'md' | 'sm';
  readonly className?: string;
  /** a row's height, for rows that hold more than one line */
  readonly rowHeight?: number;
  /** a row's words wrap instead of being cut */
  readonly wrap?: boolean;
  /**
   * The caller's own content in the closed field, rolled over when `id` changes, in place of the chosen words; the field
   * grows to the largest of `sizers`. It is seen and never said: a screen reader is given the chosen value.
   */
  readonly face?: { readonly id: string; readonly shown: ReactNode; readonly sizers: readonly ReactNode[] };
  /** the list has just been opened */
  readonly onOpen?: () => void;
};

/**
 * One choice from a few named values, as a field that drops its list below itself and pushes what is under it down,
 * so it is never cut by a window's edge or a scrolling sheet. It is the APG's select-only combobox: focus stays on the
 * field, the arrows move the highlight (`aria-activedescendant`), Enter or Space picks, Escape closes the list and only
 * the list, Home and End go to the ends, Tab leaves. Under reduced motion it opens and closes at once.
 */
export function SpringSelect<V extends string>({
  options,
  value,
  defaultValue,
  onChange,
  placeholder,
  name,
  id,
  disabled = false,
  dir,
  float = false,
  size = 'md',
  className,
  rowHeight,
  wrap = false,
  face,
  onOpen,
  ...aria
}: SpringSelectProps<V>) {
  const reduce = useReduce();
  const ownId = useSteadyId();
  const fieldId = id ?? `${ownId}-field`;
  const listId = `${ownId}-list`;
  const optionId = (index: number): string => `${ownId}-option-${index}`;

  const [held, setHeld] = useState<V | ''>(defaultValue ?? '');
  const chosen = value ?? held;
  const chosenIndex = options.findIndex((option) => option.value === chosen);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(chosenIndex, 0));
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const row = rowHeight ?? ROW;
  const visible = Math.min(options.length, MOST_ROWS);
  const listHeight = visible * row + PAD * 2;

  const scale = useMotionValue(1);
  const top = useMotionValue(PAD + active * row);
  const bottom = useMotionValue(PAD + (active + 1) * row);
  const highlightHeight = useTransform([top, bottom], ([a = 0, b = 0]: number[]) => Math.max(row - 16, b - a));

  // the highlight's two edges: the one facing the move leads on a stiff spring, the other trails on a soft one
  const moveTo = (index: number, snap = false): void => {
    if (index < 0 || index >= options.length) return;
    const nextTop = PAD + index * row;
    if (snap || reduce) {
      top.jump(nextTop);
      bottom.jump(nextTop + row);
    } else {
      const down = index > active;
      animate(top, nextTop, down ? TRAIL : LEAD);
      animate(bottom, nextTop + row, down ? LEAD : TRAIL);
    }
    setActive(index);
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(index))}`)?.scrollIntoView({ block: 'nearest' });
  };

  const press = (): void => {
    if (reduce) return;
    scale.jump(PRESSED);
    animate(scale, 1, PRESS);
  };

  const show = (): void => {
    if (disabled) return;
    setOpen(true);
    onOpen?.();
    moveTo(Math.max(chosenIndex, 0), true);
  };

  const pick = (index: number): void => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (value === undefined) setHeld(option.value);
    if (option.value !== chosen) onChange?.(option.value);
    press();
    setOpen(false);
  };

  // a press anywhere else closes the list
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent): void => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const step = (by: number): void => {
      event.preventDefault();
      if (!open) show();
      else moveTo(Math.min(options.length - 1, Math.max(0, active + by)));
    };
    switch (event.key) {
      case 'ArrowDown':
        step(1);
        return;
      case 'ArrowUp':
        step(-1);
        return;
      case 'Home':
      case 'End':
        if (!open) return;
        event.preventDefault();
        moveTo(event.key === 'Home' ? 0 : options.length - 1);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) pick(active);
        else show();
        return;
      case 'Escape':
        if (!open) return;
        // only the list closes: a window this field sits in stays open
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      case 'Tab':
        setOpen(false);
        return;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeAhead(event.key);
    }
  };

  // letters typed in a row find the first value that starts with them, as a native list does
  const typed = useRef({ text: '', at: 0 });
  const typeAhead = (letter: string): void => {
    const now = Date.now();
    const text = (now - typed.current.at < TYPE_AHEAD_MS ? typed.current.text : '') + letter.toLocaleLowerCase();
    typed.current = { text, at: now };
    const from = open ? active : Math.max(chosenIndex, 0);
    const order = options.map((_, offset) => (from + (text.length === 1 ? 1 : 0) + offset) % options.length);
    const found = order.find((index) => options[index]?.label.toLocaleLowerCase().startsWith(text));
    if (found === undefined) return;
    if (!open) {
      setOpen(true);
      onOpen?.();
    }
    moveTo(found, !open);
  };

  const label = chosenIndex >= 0 ? options[chosenIndex]?.label : placeholder;
  const longest = [placeholder ?? '', ...options.map((option) => option.label)].reduce((a, b) => (b.length > a.length ? b : a), '');

  return (
    <div ref={root} className="relative">
      {name ? <input type="hidden" name={name} value={chosen} /> : null}
      <motion.button
        id={fieldId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        disabled={disabled}
        onClick={() => {
          press();
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={onKeyDown}
        style={{ scale }}
        className={cn(
          // the stamp's field (`inputClass`): a block on its holder, radius 12, the same hairline and focus ring
          'flex w-full items-center gap-2 rounded-in border border-ink-200 bg-white text-start text-ink-900 outline-none transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60',
          face ? 'h-auto min-h-[38px] py-2 pe-2.5 ps-3 text-body' : size === 'sm' ? 'h-8 pe-2 ps-3 text-sm' : 'h-[38px] pe-2.5 ps-3 text-body',
          className,
        )}
        {...aria}
      >
        {chosenIndex >= 0 ? options[chosenIndex]?.leading : null}
        {face ? (
          <span className="relative grid min-w-0 flex-1 overflow-hidden">
            {/* every face the caller may show, unseen in one cell, holds the field still while they take turns */}
            {face.sizers.map((sizer, i) => (
              <span key={i} aria-hidden className="invisible [grid-area:1/1]">
                {sizer}
              </span>
            ))}
            <AnimatePresence initial={false}>
              <motion.span
                key={face.id}
                aria-hidden
                // as tall as the cell, so the roll travels the whole field; a face shorter than the longest stands in its middle
                className="flex flex-col justify-center [grid-area:1/1]"
                initial={reduce ? false : { y: '100%', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: '-100%', opacity: 0 }}
                transition={ROLL}
              >
                {face.shown}
              </motion.span>
            </AnimatePresence>
            <span className="sr-only">{label}</span>
          </span>
        ) : (
          <span className="relative h-5 min-w-0 flex-1 overflow-hidden">
            {/* the longest value, unseen, gives a field that sizes to its words their width; the shown one rolls over it */}
            <span aria-hidden className="invisible block truncate leading-5">
              {longest}
            </span>
            <AnimatePresence initial={false}>
              <motion.span
                key={chosen || '—'}
                dir={dir}
                initial={reduce ? false : { y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: -20, opacity: 0 }}
                transition={ROLL}
                className={cn('absolute inset-0 truncate leading-5', chosenIndex < 0 && 'text-ink-600')}
              >
                {label}
              </motion.span>
            </AnimatePresence>
          </span>
        )}
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={reduce ? { duration: 0 } : TURN} className="grid shrink-0 place-items-center text-ink-600">
          <Icon name="chevron-down" size={14} />
        </motion.span>
      </motion.button>

      <motion.div
        initial={false}
        animate={{ height: open ? listHeight + GAP : 0, opacity: open ? 1 : 0 }}
        transition={reduce ? { duration: 0 } : { height: DROP, opacity: FADE }}
        className={cn('overflow-hidden', float && 'absolute start-0 top-full z-30 w-max min-w-full max-w-[min(20rem,90vw)]', !open && 'pointer-events-none')}
        aria-hidden={!open || undefined}
      >
        <div
          ref={list}
          className="relative overflow-y-auto rounded-in border border-ink-150 bg-white shadow-hair"
          style={{ height: listHeight, marginTop: GAP, padding: PAD }}
        >
          <motion.div aria-hidden className="pointer-events-none absolute inset-x-1.5 rounded-md bg-ink-100" style={{ top, height: highlightHeight }} />
          <ul id={listId} role="listbox" aria-labelledby={fieldId} className="relative">
          {options.map((option, index) => (
            <motion.li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={index === chosenIndex}
              aria-disabled={option.disabled || undefined}
              initial={false}
              animate={open ? { opacity: 1, y: 0 } : { opacity: 0, y: -14 }}
              transition={reduce ? { duration: 0 } : { ...ROW_IN, delay: open ? ROWS_START + Math.min(index, MOST_ROWS) * ROWS_BEAT : 0 }}
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => index !== active && moveTo(index)}
              onClick={() => pick(index)}
              className={cn(
                'relative flex items-center gap-2.5 rounded-md px-3 text-body',
                option.disabled ? 'cursor-not-allowed text-ink-600' : 'cursor-pointer text-ink-900',
              )}
              style={{ height: row }}
            >
              {option.leading}
              <span dir={dir} className={cn('min-w-0 flex-1', wrap ? 'break-words leading-snug' : 'truncate')}>
                {option.label}
              </span>
              {option.note}
              <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0 text-brand-600" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <motion.path d="M5 12.5 10 17 19 7.5" initial={false} animate={{ pathLength: index === chosenIndex ? 1 : 0 }} transition={reduce ? { duration: 0 } : TICK} />
              </svg>
            </motion.li>
          ))}
          </ul>
        </div>
      </motion.div>
    </div>
  );
}
