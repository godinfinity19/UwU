'use client';

import { useEffect, useId, useRef, useState, type RefObject } from 'react';

import { useT } from '@/lib/prefs';
import { utf8Bytes, withHashtags } from '@/lib/publishing/options/compose';
import { YOUTUBE } from '@/lib/publishing/options/limits';
import type { YouTubeLanguage, YouTubeOptions, YouTubeTranslation } from '@/lib/publishing/options/types';
import { Button } from '@/components/ui/Button';
import { SpringSelect } from '@/components/ui/SpringSelect';

import type { AccountRead } from './account-reads';
import { CountedField, FieldGroup, SelectField } from './fields';
import { Rise } from './motion';

/**
 * ── A YouTube video's words in other languages (ADR-155) ─────────────────────
 *
 * YouTube shows a viewer the title and description written for their language when the video has them
 * (`localizations`), and asks first which language the video's own words are in (`snippet.defaultLanguage`). The
 * languages offered are YouTube's own list, read with the account as the window opens; a language kept from before
 * stays, named by its code, while the list is read or cannot be. Each description is counted as it is sent: with the
 * video's hashtags after it.
 */

/** A YouTube account's languages, read as the window opens. */
export type LanguagesRead = AccountRead<readonly YouTubeLanguage[]>;

type Options = { options: YouTubeOptions; onChange: (next: YouTubeOptions) => void };

/** The list's value for "not said": a language code has two or three letters before its first hyphen, never four. */
const UNSAID = 'none';

/** Language codes are compared without case, as BCP-47 reads them. */
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A language as the person reads it: YouTube's name for it, or its code while the list is not there. */
const nameIn = (listed: readonly YouTubeLanguage[], code: string): string => listed.find((language) => same(language.code, code))?.name ?? code;

/** The language the video's own words are in: required once another language goes with them, so it says so there. */
function OwnLanguage({ options, onChange, listed }: Options & { listed: readonly YouTubeLanguage[] }) {
  const t = useT();
  const { language, translations } = options;
  const missing = language === null && translations.length > 0;
  // a language kept from before stays chosen, and shown as chosen, while the list is read or cannot be
  const kept = language !== null && !listed.some((entry) => same(entry.code, language)) ? [{ value: language, label: language }] : [];
  const free = listed.filter((entry) => !translations.some((translation) => same(translation.language, entry.code)));
  return (
    <SelectField
      label={t('pub.f.ownLanguage')}
      hint={missing ? t('pub.window.youtubeLanguage') : t('pub.f.ownLanguageHint')}
      invalid={missing}
      value={language ?? UNSAID}
      onChange={(next) => onChange({ ...options, language: next === UNSAID ? null : next })}
      options={[{ value: UNSAID, label: t('pub.youtube.languageUnsaid') }, ...kept, ...free.map((entry) => ({ value: entry.code, label: entry.name }))]}
    />
  );
}

/** One other language: its title and its description, held to what the video's own are, and the way to drop it. */
function Translation({
  translation,
  name,
  hashtags,
  arrived,
  onChange,
  onRemove,
}: {
  translation: YouTubeTranslation;
  name: string;
  hashtags: readonly string[];
  /** added in this window just now: its title takes the focus, so the next keys type it */
  arrived: boolean;
  onChange: (next: YouTubeTranslation) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (arrived) box.current?.querySelector('input')?.focus();
  }, [arrived]);
  return (
    <fieldset ref={box} className="sheet-tile flex min-w-0 flex-col gap-4 p-3.5">
      <legend className="px-1 text-sm font-semibold text-ink-900">
        <bdi>{name}</bdi>
      </legend>
      <CountedField label={t('pub.f.title')} value={translation.title} onChange={(title) => onChange({ ...translation, title })} max={YOUTUBE.titleMax} />
      <CountedField
        label={t('pub.f.description')}
        value={translation.description}
        onChange={(description) => onChange({ ...translation, description })}
        max={YOUTUBE.descriptionBytesMax}
        count={utf8Bytes(withHashtags(translation.description, hashtags))}
        multiline
        rows={3}
      />
      <div>
        <Button size="sm" variant="ghost" icon="trash" onClick={onRemove}>
          {t('pub.f.remove', { name })}
        </Button>
      </div>
    </fieldset>
  );
}

/** Why no language can be added now, or what adding one does. */
function useAddHint(languages: LanguagesRead, full: boolean): string {
  const t = useT();
  if (full) return t('pub.f.tag.full');
  if (languages.status === 'reading') return t('pub.youtube.languagesReading');
  if (languages.status === 'failed') return t('pub.youtube.languagesFailed');
  return t('pub.f.otherLanguagesHint');
}

/**
 * Where the keys go once a language was removed: the button that was pressed left with it, so focus moves to the
 * list's own control, or to the list itself while that control is locked. Read after the removal is drawn, since a
 * full list's control is locked until then.
 */
function useFocusAfterRemoval(addId: string): { readonly list: RefObject<HTMLDivElement | null>; readonly removed: () => void } {
  const list = useRef<HTMLDivElement>(null);
  const [removals, setRemovals] = useState(0);
  useEffect(() => {
    if (removals === 0) return;
    const control = document.getElementById(addId);
    if (control instanceof HTMLButtonElement && !control.disabled) control.focus();
    else list.current?.focus();
  }, [removals, addId]);
  return { list, removed: () => setRemovals((count) => count + 1) };
}

/** Each other language with its own title and description, and the list YouTube offers to add one from. */
function OtherLanguages({ options, onChange, languages, listed }: Options & { languages: LanguagesRead; listed: readonly YouTubeLanguage[] }) {
  const t = useT();
  const addId = useId();
  const hintId = useId();
  const [arrived, setArrived] = useState<string | null>(null);
  const { list, removed } = useFocusAfterRemoval(addId);
  const { translations } = options;
  const full = translations.length >= YOUTUBE.translationsMax;
  const hint = useAddHint(languages, full);
  const used = [...(options.language === null ? [] : [options.language]), ...translations.map((translation) => translation.language)];
  const free = listed.filter((entry) => !used.some((code) => same(code, entry.code)));
  const setTranslations = (next: readonly YouTubeTranslation[]): void => onChange({ ...options, translations: next });
  const add = (language: string): void => {
    setArrived(language);
    setTranslations([...translations, { language, title: '', description: '' }]);
  };
  const remove = (language: string): void => {
    setTranslations(translations.filter((translation) => translation.language !== language));
    removed();
  };

  return (
    <div ref={list} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={addId} className="eyebrow">
          {t('pub.f.otherLanguages')}
        </label>
        <span className="font-mono text-mono-sm tabular-nums text-ink-600">{t('pub.f.count', { n: translations.length, max: YOUTUBE.translationsMax })}</span>
      </div>
      {translations.map((translation) => (
        <Rise key={translation.language} index={0}>
          <Translation
            translation={translation}
            name={nameIn(listed, translation.language)}
            hashtags={options.hashtags}
            arrived={arrived === translation.language}
            onChange={(next) => setTranslations(translations.map((held) => (held.language === translation.language ? next : held)))}
            onRemove={() => remove(translation.language)}
          />
        </Rise>
      ))}
      <SpringSelect<string>
        id={addId}
        value=""
        placeholder={t('pub.f.languageAdd')}
        disabled={full || free.length === 0}
        aria-describedby={hintId}
        onChange={add}
        options={free.map((entry) => ({ value: entry.code, label: entry.name }))}
      />
      <p id={hintId} className="text-xs text-ink-600">
        {hint}
      </p>
    </div>
  );
}

/** The video's languages: the one its own words are in, then each other language with its own title and description. */
export function YouTubeLanguages({ options, onChange, languages }: Options & { languages: LanguagesRead }) {
  const t = useT();
  const listed = languages.status === 'ready' ? languages.value : [];
  return (
    <FieldGroup title={t('pub.f.languages')}>
      <OwnLanguage options={options} onChange={onChange} listed={listed} />
      <OtherLanguages options={options} onChange={onChange} languages={languages} listed={listed} />
    </FieldGroup>
  );
}
