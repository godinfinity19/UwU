'use client';

import { AnimatePresence } from 'framer-motion';
import { useMemo, useState } from 'react';

import { tagOf } from '@/lib/i18n';
import { PLATFORMS } from '@/lib/platforms/brand';
import { usePrefs, useT } from '@/lib/prefs';
import { withHashtags } from '@/lib/publishing/options/compose';
import { COUNTRY_CODES, type CountryCode } from '@/lib/publishing/options/countries';
import { AB_GOALS, FACEBOOK, type AbGoal } from '@/lib/publishing/options/limits';
import type { AbVersion, FacebookOptions } from '@/lib/publishing/options/types';
import { useSteadyId } from '@/lib/steady-id';
import { Button } from '@/components/ui/Button';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { TagChip } from '@/components/ui/TagChip';

import { Advanced } from './advanced';
import { PictureSlot } from './cover';
import { AB_DURATIONS } from './draft';
import { facebookCount } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, SelectField, SwitchField, TagsField } from './fields';
import { Rise } from './motion';

/**
 * ── A Reel on a Facebook Page: everything its API takes (ADR-117) ────────────
 *
 * In front, its words: a title, a description and hashtags. Folded under "Advanced": who sees it (countries and an
 * age), the AI label, a draft left on the Page, and a test of up to three more versions that Facebook judges and
 * publishes the best of. What the API does not take is said at the end (`FieldNotes`), never drawn as a control.
 * The cover is its own step (`cover.tsx`). A clip longer than a Reel goes to the Page as a video (PRD-37), which
 * takes the words, the audience and the cover but none of the Reel's own three switches: they are drawn off, and say why.
 */

const INK = PLATFORMS.facebook.ink;
const MIN_AGE_ANY = 'any';
/** A test starts with one more version, and a day to judge it by: Meta takes thirty minutes to a week. */
const FIRST_TEST = { goal: 'REELS_PLAYS', minutes: 1440, versions: [{ title: '', description: '' }] } as const;

type Options = { options: FacebookOptions; onChange: (next: FacebookOptions) => void };

export type FacebookAdvancedProps = Options & {
  /** each extra version's own cover, in order */
  versionCovers: readonly (Blob | null)[];
  onVersionCovers: (next: readonly (Blob | null)[]) => void;
  /** the window publishes later: a draft is not scheduled, and the switch says so */
  scheduled: boolean;
  /** the clip goes to the Page as a video, not a Reel (`facebookDoor`, PRD-37): the Reel's own switches are drawn off */
  pageVideo: boolean;
};

/** The words a Page Reel goes with: what most people set, and all most people need. */
export function FacebookWords({ options, onChange }: Options) {
  const t = useT();
  const set = <K extends keyof FacebookOptions>(key: K, value: FacebookOptions[K]): void => onChange({ ...options, [key]: value });
  return (
    <FieldGroup>
      <Rise index={0}>
        <CountedField label={t('pub.f.title')} value={options.title} onChange={(title) => set('title', title)} max={FACEBOOK.titleMax} />
      </Rise>
      <Rise index={1}>
        <CountedField
          label={t('pub.f.description')}
          value={options.description}
          onChange={(description) => set('description', description)}
          max={FACEBOOK.descriptionMax}
          count={facebookCount(options)}
          multiline
          rows={3}
        />
      </Rise>
      <Rise index={2}>
        <TagsField
          label={t('pub.f.hashtags')}
          placeholder={t('pub.f.hashtagsAdd')}
          kind="hashtag"
          values={options.hashtags}
          onChange={(hashtags) => set('hashtags', hashtags)}
          max={FACEBOOK.hashtagsMax}
        />
      </Rise>
    </FieldGroup>
  );
}

/** The countries a Reel is kept to, named in the reader's language, added from a native list. */
function CountriesField({ values, onChange }: { values: readonly CountryCode[]; onChange: (next: readonly CountryCode[]) => void }) {
  const t = useT();
  const { locale } = usePrefs();
  const id = useSteadyId();
  const hintId = useSteadyId();
  const names = useMemo(() => {
    const display = new Intl.DisplayNames([tagOf(locale)], { type: 'region' });
    return COUNTRY_CODES.map((code) => ({ code, name: display.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, tagOf(locale)));
  }, [locale]);
  const nameOf = (code: CountryCode): string => names.find((entry) => entry.code === code)?.name ?? code;
  const full = values.length >= FACEBOOK.countriesMax;

  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="eyebrow">
          {t('pub.f.countries')}
        </label>
        <span className="font-mono text-mono-sm tabular-nums text-ink-600">{t('pub.f.count', { n: values.length, max: FACEBOOK.countriesMax })}</span>
      </div>
      {values.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          <AnimatePresence initial={false}>
            {values.map((code) => (
              <TagChip key={code} removeLabel={t('pub.f.remove', { name: nameOf(code) })} onRemove={() => onChange(values.filter((held) => held !== code))}>
                {nameOf(code)}
              </TagChip>
            ))}
          </AnimatePresence>
        </ul>
      ) : null}
      <SpringSelect<CountryCode>
        id={id}
        value=""
        placeholder={t('pub.f.countriesAdd')}
        disabled={full}
        aria-describedby={hintId}
        onChange={(code) => {
          if (!values.includes(code)) onChange([...values, code]);
        }}
        options={names.filter((entry) => !values.includes(entry.code)).map((entry) => ({ value: entry.code, label: entry.name }))}
      />
      <p id={hintId} className="mt-1.5 text-xs text-ink-600">
        {full ? t('pub.f.tag.full') : t('pub.f.countriesHint')}
      </p>
    </div>
  );
}

type AbTest = NonNullable<FacebookOptions['abTest']>;

/** A version's place in the list, kept while versions before it are removed: its cover picker stays its own. */
const nextVersionKey = (() => {
  let last = 0;
  return (): number => ++last;
})();

/** The test's other versions: each its own words and, if the person wants, its own cover. */
function VersionTest({ test, options, onChange, versionCovers, onVersionCovers }: { test: AbTest } & Omit<FacebookAdvancedProps, 'scheduled' | 'pageVideo'>) {
  const t = useT();
  const [keys, setKeys] = useState<readonly number[]>(() => test.versions.map(() => nextVersionKey()));
  const setTest = (next: Partial<AbTest>): void => onChange({ ...options, abTest: { ...test, ...next } });
  const setVersion = (index: number, next: Partial<AbVersion>): void =>
    setTest({ versions: test.versions.map((version, i) => (i === index ? { ...version, ...next } : version)) });
  const add = (): void => {
    setTest({ versions: [...test.versions, { title: '', description: '' }] });
    setKeys([...keys, nextVersionKey()]);
  };
  const remove = (index: number): void => {
    setTest({ versions: test.versions.filter((_, i) => i !== index) });
    setKeys(keys.filter((_, i) => i !== index));
    onVersionCovers(versionCovers.filter((_, i) => i !== index));
  };

  return (
    <div className="sheet-note flex flex-col gap-4 p-3.5">
      <p className="text-xs text-ink-700">{t('pub.ab.main')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField<AbGoal>
          label={t('pub.f.abGoal')}
          value={test.goal}
          onChange={(goal) => setTest({ goal })}
          options={AB_GOALS.map((goal) => ({ value: goal, label: t(`pub.ab.goal.${goal}`) }))}
        />
        <SelectField
          label={t('pub.f.abDuration')}
          value={String(test.minutes)}
          onChange={(minutes) => setTest({ minutes: Number(minutes) })}
          options={AB_DURATIONS.map((entry) => ({ value: String(entry.minutes), label: t(`pub.dur.${entry.key}`) }))}
        />
      </div>
      {test.versions.map((version, index) => (
        <fieldset key={keys[index] ?? `extra-${index}`} className="sheet-tile flex min-w-0 flex-col gap-4 p-3.5">
          <legend className="px-1 text-sm font-semibold text-ink-900">{t('pub.ab.version', { n: index + 2 })}</legend>
          <CountedField label={t('pub.f.title')} value={version.title} onChange={(title) => setVersion(index, { title })} max={FACEBOOK.titleMax} />
          <CountedField
            label={t('pub.f.description')}
            value={version.description}
            onChange={(description) => setVersion(index, { description })}
            max={FACEBOOK.descriptionMax}
            count={withHashtags(version.description, options.hashtags).length}
            multiline
            rows={3}
          />
          <PictureSlot
            legend={t('pub.f.versionCover')}
            image={versionCovers[index] ?? null}
            onChange={(image) => onVersionCovers(test.versions.map((_, i) => (i === index ? image : (versionCovers[i] ?? null))))}
          />
          <div>
            <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(index)}>
              {t('pub.ab.remove', { n: index + 2 })}
            </Button>
          </div>
        </fieldset>
      ))}
      {test.versions.length < FACEBOOK.abVersionsMax - 1 ? (
        <div>
          <Button size="sm" variant="paper" icon="plus" onClick={add}>
            {t('pub.ab.add')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** What a Page Reel can also be set to, folded until it is wanted; a Page video's Reel-only switches drawn off. */
export function FacebookAdvanced({ options, onChange, versionCovers, onVersionCovers, scheduled, pageVideo }: FacebookAdvancedProps) {
  const t = useT();
  const set = <K extends keyof FacebookOptions>(key: K, value: FacebookOptions[K]): void => onChange({ ...options, [key]: value });
  const testing = !pageVideo && options.abTest !== null;
  /** A Reel-only switch's hint: its own, or why a Page video does not take it. */
  const reelHint = (own: string): string => (pageVideo ? t('pub.f.reelOnlyHint') : own);

  return (
    <Advanced hint={t('pub.window.advancedHint.facebook')}>
      <FieldGroup title={t('pub.f.audience')}>
        <p className="-mt-2 text-xs text-ink-600">{t('pub.f.audience.public')}</p>
        <CountriesField values={options.countries} onChange={(countries) => set('countries', countries)} />
        <SelectField
          label={t('pub.f.minAge')}
          value={options.minAge === null ? MIN_AGE_ANY : String(options.minAge)}
          onChange={(age) => set('minAge', age === MIN_AGE_ANY ? null : (Number(age) as NonNullable<FacebookOptions['minAge']>))}
          options={[
            { value: MIN_AGE_ANY, label: t('pub.f.minAge.any') },
            ...FACEBOOK.minAges.map((age) => ({ value: String(age), label: t('pub.f.minAge.n', { n: age }) })),
          ]}
        />
      </FieldGroup>
      <FieldGroup>
        <SwitchField
          label={t('pub.f.aiLabel')}
          hint={reelHint(t('pub.f.aiLabelHint', { platform: 'Facebook' }))}
          checked={!pageVideo && options.aiLabel}
          disabled={pageVideo}
          onChange={(aiLabel) => set('aiLabel', aiLabel)}
          onColor={INK}
        />
        <SwitchField
          label={t('pub.f.draft')}
          hint={reelHint(options.draft && scheduled ? t('pub.f.draftNotScheduled') : t('pub.f.draftHint'))}
          checked={!pageVideo && options.draft && !testing}
          disabled={pageVideo || testing}
          onChange={(draft) => set('draft', draft)}
          onColor={INK}
        />
        <SwitchField
          label={t('pub.f.abtest')}
          hint={reelHint(t('pub.f.abtestHint'))}
          checked={testing}
          disabled={pageVideo}
          onChange={(on) => {
            onChange({ ...options, draft: on ? false : options.draft, abTest: on ? { ...FIRST_TEST, versions: [...FIRST_TEST.versions] } : null });
            if (!on) onVersionCovers([]);
          }}
          onColor={INK}
        />
        {testing && options.abTest ? (
          <VersionTest test={options.abTest} options={options} onChange={onChange} versionCovers={versionCovers} onVersionCovers={onVersionCovers} />
        ) : null}
      </FieldGroup>
      <FieldNotes platform="facebook" />
    </Advanced>
  );
}
