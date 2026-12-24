'use client';

import { AnimatePresence } from 'framer-motion';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { PUBLISH_FIELDS, type FieldState } from '@/lib/publishing/options/catalogue';
import { isHttpLink } from '@/lib/publishing/options/compose';
import { PLATFORM_REGISTRY, type SocialPlatformId } from '@/lib/publishing/platforms';
import { useSteadyId } from '@/lib/steady-id';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { inputClass, textareaClass } from '@/components/ui/Modal';
import { LetterMeter, useLetterThrow } from '@/components/ui/LetterLimit';
import { useMentionPicker } from '@/components/ui/MentionMenu';
import { TagChip } from '@/components/ui/TagChip';
import { fitToLimit } from '@/components/ui/letter-limit';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Switch } from '@/components/ui/Switch';

import { addTag, splitTyped, type TagKind, type TagRefusal } from './draft';

/**
 * ── The publish window's fields (ADR-117) ────────────────────────────────────
 *
 * One look for every platform's panel: a label with what the platform takes counted beside it, the field, and a
 * hint under it. A counter past its limit turns red and the window will not send; the server reads it all again.
 */

const COUNTER = 'font-mono text-mono-sm tabular-nums';

function Counter({ id, n, max }: { id: string; n: number; max: number }) {
  const t = useT();
  const over = n > max;
  return (
    <span id={id} className={cn(COUNTER, over ? 'font-semibold text-critical-ink' : 'text-ink-600')}>
      {t('pub.f.count', { n, max })}
    </span>
  );
}

/** A label, with what sits at its end (a counter) and the field's hint under the field. */
function Labelled({ id, label, end, hint, hintId, children }: { id: string; label: string; end?: ReactNode; hint?: string; hintId: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="eyebrow">
          {label}
        </label>
        {end}
      </div>
      {children}
      {hint ? (
        <p id={hintId} className="mt-1.5 text-xs text-ink-600">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Words a platform counts: a line or a few, with DesignBookmark's Letter Limit beside them (`LetterMeter`, ADR-124).
 * `count` is what the platform will count when it differs from what was typed (a description with its hashtags): such
 * a field shows it in red past the limit. A field whose count is its own length stops at its limit: what runs past it
 * is thrown out of the end of the text as letters, the meter shakes its head, and a screen reader is told once.
 */
export function CountedField({
  label,
  hint,
  value,
  onChange,
  max,
  count,
  multiline = false,
  rows = 4,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  max: number;
  count?: number;
  multiline?: boolean;
  rows?: number;
}) {
  const t = useT();
  const id = useSteadyId();
  const hintId = useSteadyId();
  const countId = useSteadyId();
  const statusId = useSteadyId();
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [refusals, setRefusals] = useState(0);
  const { layer, throwOut } = useLetterThrow(fieldRef);
  const n = count ?? value.length;
  const hard = count === undefined;
  // a caption (a field of a few lines) suggests whom to mention as "@" is typed (`MentionMenu`, ADR-124)
  const mention = useMentionPicker({ field: fieldRef, value, onChange: (next) => change(next, false) });
  const mentions = multiline && mention.enabled;

  const change = (next: string, composing: boolean): void => {
    // a word an input method is still composing is let through; the next keystroke is measured
    if (!hard || composing) {
      onChange(next);
      return;
    }
    const { kept, cut } = fitToLimit(next, max);
    if (cut) {
      throwOut(cut, kept);
      setRefusals((seen) => seen + 1);
    }
    onChange(kept);
  };

  const field = {
    id,
    ref: fieldRef,
    // empty, a field takes the page's direction (an empty `auto` reads left to right); typed, its words decide
    dir: value ? ('auto' as const) : undefined,
    value,
    'aria-invalid': n > max || undefined,
    'aria-describedby': [countId, statusId, hint ? hintId : ''].filter(Boolean).join(' '),
  };
  const end = (
    <span id={countId} className="flex items-center">
      <span className="sr-only">{t('pub.f.count', { n, max })}</span>
      <LetterMeter length={n} max={max} refusals={refusals} />
    </span>
  );
  return (
    <Labelled id={id} label={label} hint={hint} hintId={hintId} end={end}>
      <div className="relative">
        {multiline ? (
          <textarea
            {...field}
            {...(mentions ? mention.fieldProps : {})}
            rows={rows}
            onChange={(event) => {
              change(event.target.value, event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing);
              if (mentions) requestAnimationFrame(mention.look);
            }}
            onKeyDown={(event) => {
              if (mentions) mention.onKeyDown(event);
            }}
            onKeyUp={(event) => {
              if (mentions && (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End')) mention.look();
            }}
            onClick={() => {
              if (mentions) mention.look();
            }}
            className={textareaClass}
          />
        ) : (
          <input {...field} onChange={(event) => change(event.target.value, event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing)} className={inputClass} />
        )}
        {layer}
        {mentions ? mention.layer : null}
      </div>
      {/* said once when a refusal first happens, then only when it happens again after the text was under its limit */}
      <p id={statusId} role="status" className="sr-only">
        {refusals > 0 && n >= max ? t('pub.f.cut') : ''}
      </p>
    </Labelled>
  );
}

const REFUSALS: Record<TagKind, Record<TagRefusal, MessageKey>> = {
  hashtag: { invalid: 'pub.f.tag.invalid', duplicate: 'pub.f.tag.duplicate', full: 'pub.f.tag.full' },
  handle: { invalid: 'pub.f.handle.invalid', duplicate: 'pub.f.tag.duplicate', full: 'pub.f.tag.full' },
  youtube: { invalid: 'pub.f.ytag.invalid', duplicate: 'pub.f.tag.duplicate', full: 'pub.f.tag.full' },
};

/** The mark a chip shows before its tag: a YouTube tag is a plain word or phrase. */
const MARKS: Record<TagKind, string> = { hashtag: '#', handle: '@', youtube: '' };

/** Enter, or a comma in either script, adds what was typed. */
const ADDS = new Set(['Enter', ',', '،']);

/**
 * Hashtags or account names, each a chip with its own remove button. Enter, a comma, the Add button or a paste of
 * several adds them, cleaned the way the server cleans them; an Enter that confirms a word an input method is still
 * composing adds nothing (`isComposing`, and `keyCode` 229 for Safari).
 */
export function TagsField({
  label,
  hint,
  placeholder,
  kind,
  values,
  onChange,
  max,
}: {
  label: string;
  hint?: string;
  placeholder: string;
  kind: TagKind;
  values: readonly string[];
  onChange: (next: readonly string[]) => void;
  max: number;
}) {
  const t = useT();
  const id = useSteadyId();
  const hintId = useSteadyId();
  const countId = useSteadyId();
  const statusId = useSteadyId();
  const [typed, setTyped] = useState('');
  const [refused, setRefused] = useState<TagRefusal | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mark = MARKS[kind];

  const commit = (raw: string): void => {
    let list = values;
    let last: TagRefusal | null = null;
    for (const part of splitTyped(raw, kind)) {
      const next = addTag(list, part, kind, max);
      list = next.list;
      last = next.refused ?? last;
    }
    if (list !== values) onChange(list);
    setRefused(last);
    // an invalid word stays, for the person to mend
    if (last !== 'invalid') setTyped('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // Backspace in an empty field takes the last chip back, as the reference does
    if (event.key === 'Backspace' && typed === '' && values.length > 0) {
      event.preventDefault();
      onChange(values.slice(0, -1));
      return;
    }
    if (!ADDS.has(event.key)) return;
    event.preventDefault();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    commit(typed);
  };

  return (
    <Labelled id={id} label={label} hint={hint} hintId={hintId} end={<Counter id={countId} n={values.length} max={max} />}>
      <div className="flex items-start gap-2">
        {/* DesignBookmark's Tag Input: the chips live in the field, beside what is being typed */}
        <div
          onClick={() => inputRef.current?.focus()}
          className="flex min-h-[38px] min-w-0 flex-1 cursor-text flex-wrap items-center gap-1.5 rounded-in border border-ink-200 bg-white px-1.5 py-1 transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20"
        >
          {values.length > 0 ? (
            <ul className="flex min-w-0 flex-wrap gap-1.5">
              <AnimatePresence initial={false}>
                {values.map((value) => (
                  <TagChip key={value} removeLabel={t('pub.f.remove', { name: `${mark}${value}` })} onRemove={() => onChange(values.filter((held) => held !== value))}>
                    {mark}
                    {value}
                  </TagChip>
                ))}
              </AnimatePresence>
            </ul>
          ) : null}
          <input
            ref={inputRef}
            id={id}
            // empty, the page's direction, so a placeholder in Arabic reads right to left; typed, its words decide
            dir={typed ? 'auto' : undefined}
            value={typed}
            placeholder={values.length > 0 ? undefined : placeholder}
            onChange={(event) => {
              setTyped(event.target.value);
              setRefused(null);
            }}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData('text');
              if (splitTyped(pasted, kind).length < 2) return;
              event.preventDefault();
              // what was typed and what was pasted stay two tags, a YouTube tag's spaces included
              commit(`${typed}${kind === 'youtube' ? ',' : ' '}${pasted}`);
            }}
            aria-invalid={refused === 'invalid' || undefined}
            aria-describedby={[countId, statusId, hint ? hintId : ''].filter(Boolean).join(' ')}
            className="h-7 min-w-[7rem] flex-1 border-0 bg-transparent px-1.5 text-body text-ink-900 outline-none placeholder:text-ink-500"
          />
        </div>
        <Button variant="paper" icon="plus" onClick={() => commit(typed)}>
          {t('pub.f.add')}
        </Button>
      </div>
      {/* always present, so a reader hears it when it speaks; it takes no room until it does */}
      <p id={statusId} role="status" className="text-xs text-critical-ink [&:not(:empty)]:mt-1">
        {refused ? t(REFUSALS[kind][refused]) : ''}
      </p>
    </Labelled>
  );
}

/** A web address a viewer opens from a post (Snapchat, Pinterest): empty for none, otherwise a full http(s) address. */
export function LinkField({ label, hint, value, onChange, max }: { label: string; hint: string; value: string; onChange: (next: string) => void; max: number }) {
  const t = useT();
  const id = useSteadyId();
  const hintId = useSteadyId();
  const statusId = useSteadyId();
  const invalid = value !== '' && !isHttpLink(value);
  return (
    <Labelled id={id} label={label} hint={hint} hintId={hintId}>
      <input
        id={id}
        type="url"
        inputMode="url"
        dir="ltr"
        value={value}
        maxLength={max}
        placeholder="https://"
        onChange={(event) => onChange(event.target.value.trim())}
        aria-invalid={invalid || undefined}
        aria-describedby={`${hintId} ${statusId}`}
        className={inputClass}
      />
      <p id={statusId} role="status" className="text-xs text-critical-ink [&:not(:empty)]:mt-1">
        {invalid ? t('pub.f.linkInvalid') : ''}
      </p>
    </Labelled>
  );
}

/** An on/off choice: its words and hint on one side, its switch on the other, named by its label. */
export function SwitchField({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
  onColor,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  onColor?: string;
}) {
  const id = useSteadyId();
  const hintId = useSteadyId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className={cn('block text-body font-medium', disabled ? 'text-ink-600' : 'text-ink-900')}>
          {label}
        </label>
        {hint ? (
          <p id={hintId} className="mt-0.5 text-xs text-ink-600">
            {hint}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        onColor={onColor}
        aria-describedby={hint ? hintId : undefined}
        className="mt-0.5"
      />
    </div>
  );
}

/** A choice of a few named values, as the spring list (`SpringSelect`): its keyboard and its screen-reader words come with it. */
export function SelectField<V extends string>({
  label,
  hint,
  value,
  onChange,
  options,
  invalid = false,
}: {
  label: string;
  hint?: string;
  value: V;
  onChange: (next: V) => void;
  options: readonly { readonly value: V; readonly label: string }[];
  /** the choice as it stands cannot be sent: the hint says why */
  invalid?: boolean;
}) {
  const id = useSteadyId();
  const hintId = useSteadyId();
  return (
    <Labelled id={id} label={label} hint={hint} hintId={hintId}>
      <SpringSelect id={id} value={value} onChange={onChange} options={options} aria-describedby={hint ? hintId : undefined} aria-invalid={invalid || undefined} />
    </Labelled>
  );
}

const CHIP = 'inline-flex items-center gap-1 rounded-full border px-2.5 py-[3px] text-xs font-medium';

/** The named fields of a platform in one state, as chips: what is coming (locked) or what its API does not have. */
export function FieldChips({ platform, state }: { platform: SocialPlatformId; state: FieldState }) {
  const t = useT();
  const fields = PUBLISH_FIELDS[platform].filter((field) => field.state === state);
  if (fields.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {fields.map((field) => (
        <li
          key={field.id}
          className={cn(CHIP, state === 'not-in-api' ? 'border-ink-150 bg-white text-ink-700' : 'border-dashed border-ink-300 bg-ink-50 text-ink-700')}
        >
          {state === 'soon' ? <Icon name="lock" size={10} strokeWidth={2} /> : null}
          {t(`pub.field.${field.id}`)}
        </li>
      ))}
    </ul>
  );
}

/** What a built platform's panel cannot set yet, and what only the platform's own app can: said, never drawn as controls. */
export function FieldNotes({ platform }: { platform: SocialPlatformId }) {
  const t = useT();
  const name = PLATFORM_REGISTRY[platform].name;
  const has = (state: FieldState): boolean => PUBLISH_FIELDS[platform].some((field) => field.state === state);
  return (
    <div className="sheet-note flex flex-col gap-3 p-3.5">
      {has('soon') ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-ink-700">{t('pub.window.soonHint')}</p>
          <FieldChips platform={platform} state="soon" />
        </div>
      ) : null}
      {has('not-in-api') ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-ink-700">{t('pub.window.unavailable', { platform: name })}</p>
          <FieldChips platform={platform} state="not-in-api" />
          <p className="text-xs text-ink-600">{t('pub.window.unavailableHint', { platform: name })}</p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A group of fields under its own heading, a hairline above it. The heading is one level under the window's title:
 * a platform's panel stands right under that title, with no heading between the two for a reader to step through.
 */
export function FieldGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 border-t border-ink-150 pt-5 first:border-t-0 first:pt-0">
      {title ? <h3 className="text-body font-semibold text-ink-900">{title}</h3> : null}
      {children}
    </div>
  );
}
