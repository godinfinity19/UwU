'use client';

import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { YOUTUBE, YOUTUBE_LICENSES, YOUTUBE_PRIVACY } from '@/lib/publishing/options/limits';
import type { YouTubeCategory, YouTubeOptions } from '@/lib/publishing/options/types';
import { Pills } from '@/components/ui/Pills';

import type { AccountRead } from './account-reads';
import { Advanced } from './advanced';
import { Agreement, AgreementLink } from './agreement';
import { youtubeCounts } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, SelectField, SwitchField, TagsField } from './fields';
import { Rise } from './motion';
import { YouTubeLanguages, type LanguagesRead, type TranslationWriter } from './youtube-languages';

/** A YouTube account's categories, read as the window opens (ADR-153). */
export type CategoriesRead = AccountRead<readonly YouTubeCategory[]>;

/** The list's value for "no category chosen": YouTube's ids are digits, so it can never be one. */
const DEFAULT_CATEGORY = 'default';

/**
 * ── A video on YouTube: what its Data API takes (ADR-118) ────────────────────
 *
 * In front, what YouTube's own upload asks first: the title (required), the description counted in bytes as YouTube
 * counts it (an Arabic letter takes two) with the hashtags added to it, the tags, who can watch, and whether it is made
 * for children (YouTube asks every video); then what publishing agrees to, YouTube's Terms of Service, which its API
 * Services policies ask the product to link. A vertical clip of 3 minutes or less shows as a Short by itself. Folded
 * under "Advanced" (ADR-153): the category, the licence, paid promotion, whether subscribers are told, altered or
 * synthetic content, and the video's languages (`youtube-languages.tsx`, ADR-155). YouTube publishes a scheduled video
 * as public at its time, so the visibility says so while the window schedules.
 */

const INK = PLATFORMS.youtube.ink;

/** YouTube's Terms of Service: every upload is bound by them, and its API Services policies ask the product to link them (III.A.1). */
export const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms';

type Options = { options: YouTubeOptions; onChange: (next: YouTubeOptions) => void };

/** What publishing to YouTube agrees to, shown before the press: in the panel, and again in the review. */
export function YouTubeAgreement() {
  const t = useT();
  return (
    <Agreement>
      {t('pub.youtube.agree')}{' '}
      <AgreementLink href={YOUTUBE_TERMS_URL}>{t('pub.youtube.terms')}</AgreementLink>
      {t('pub.youtube.agreeEnd')}
    </Agreement>
  );
}

export function YouTubeWords({
  options,
  onChange,
  scheduled,
}: Options & {
  /** the window publishes later: the control plane uploads the video at its time, as it was chosen */
  scheduled: boolean;
}) {
  const t = useT();
  const set = <K extends keyof YouTubeOptions>(key: K, value: YouTubeOptions[K]): void => onChange({ ...options, [key]: value });
  const counts = youtubeCounts(options);

  return (
    <FieldGroup>
      <Rise index={0}>
        <CountedField label={t('pub.f.title')} hint={t('pub.f.youtubeTitleHint')} value={options.title} onChange={(title) => set('title', title)} max={YOUTUBE.titleMax} />
      </Rise>
      <Rise index={1}>
        <CountedField
          label={t('pub.f.description')}
          hint={t('pub.f.bytesHint')}
          value={options.description}
          onChange={(description) => set('description', description)}
          max={YOUTUBE.descriptionBytesMax}
          count={counts.descriptionBytes}
          multiline
          rows={4}
        />
      </Rise>
      <Rise index={2}>
        <TagsField
          label={t('pub.f.hashtags')}
          hint={t('pub.f.youtubeHashtagsHint')}
          placeholder={t('pub.f.hashtagsAdd')}
          kind="hashtag"
          values={options.hashtags}
          onChange={(hashtags) => set('hashtags', hashtags)}
          max={YOUTUBE.hashtagsMax}
        />
      </Rise>
      <Rise index={3}>
        <TagsField
          label={t('pub.f.tags')}
          hint={t('pub.f.tagsHint', { n: counts.tagsChars, max: YOUTUBE.tagsCharsMax })}
          placeholder={t('pub.f.tagsAdd')}
          kind="youtube"
          values={options.tags}
          onChange={(tags) => set('tags', tags)}
          max={YOUTUBE.tagsMax}
        />
      </Rise>
      <Rise index={4}>
        <Pills
          legend={t('pub.f.visibility')}
          value={options.privacy}
          options={YOUTUBE_PRIVACY.map((privacy) => ({ value: privacy, label: t(`pub.youtube.privacy.${privacy}`) }))}
          onChange={(privacy) => set('privacy', privacy)}
          hint={scheduled ? t('pub.f.youtubeScheduledHint') : t(`pub.youtube.privacyHint.${options.privacy}`)}
        />
      </Rise>
      <Rise index={5}>
        <SwitchField
          label={t('pub.f.madeForKids')}
          hint={t('pub.f.madeForKidsHint')}
          checked={options.madeForKids}
          onChange={(madeForKids) => set('madeForKids', madeForKids)}
          onColor={INK}
        />
      </Rise>
      <Rise index={6}>
        <YouTubeAgreement />
      </Rise>
    </FieldGroup>
  );
}

/** The choice of a category: YouTube's own list in the reader's language, or the channel's default while there is none. */
function CategoryField({ value, onChange, categories }: { value: string | null; onChange: (next: string | null) => void; categories: CategoriesRead }) {
  const t = useT();
  const listed = categories.status === 'ready' ? categories.value : [];
  const hint =
    categories.status === 'reading' ? t('pub.youtube.categoriesReading') : categories.status === 'failed' ? t('pub.youtube.categoriesFailed') : t('pub.f.categoryHint');
  // a category kept from before stays chosen, and shown as chosen, even while the list is read or cannot be: what the
  // field shows is always what will be sent
  const kept = value !== null && !listed.some((category) => category.id === value) ? [{ value, label: t('pub.youtube.categoryKept') }] : [];
  return (
    <SelectField
      label={t('pub.f.category')}
      hint={hint}
      value={value ?? DEFAULT_CATEGORY}
      onChange={(next) => onChange(next === DEFAULT_CATEGORY ? null : next)}
      options={[
        { value: DEFAULT_CATEGORY, label: t('pub.youtube.categoryDefault') },
        ...kept,
        ...listed.map((category) => ({ value: category.id, label: category.title })),
      ]}
    />
  );
}

/**
 * What a YouTube video can also be set to, folded until it is wanted (ADR-153): its category, as YouTube names them;
 * its licence; whether it holds paid promotion; whether the subscribers are told; altered or synthetic content; and
 * its words in other languages (ADR-155).
 */
export function YouTubeAdvanced({
  options,
  onChange,
  categories,
  languages,
  writer,
}: Options & { categories: CategoriesRead; languages: LanguagesRead; writer: TranslationWriter | null }) {
  const t = useT();
  const set = <K extends keyof YouTubeOptions>(key: K, value: YouTubeOptions[K]): void => onChange({ ...options, [key]: value });
  return (
    <Advanced hint={t('pub.window.advancedHint.youtube')}>
      <FieldGroup>
        <CategoryField value={options.category} onChange={(category) => set('category', category)} categories={categories} />
        <Pills
          legend={t('pub.f.license')}
          value={options.license}
          options={YOUTUBE_LICENSES.map((license) => ({ value: license, label: t(`pub.youtube.license.${license}`) }))}
          onChange={(license) => set('license', license)}
          hint={t(`pub.youtube.licenseHint.${options.license}`)}
        />
        <SwitchField
          label={t('pub.f.paidPromotion')}
          hint={t('pub.f.paidPromotionHint')}
          checked={options.paidPromotion}
          onChange={(paidPromotion) => set('paidPromotion', paidPromotion)}
          onColor={INK}
        />
        <SwitchField
          label={t('pub.f.notify')}
          hint={t('pub.f.notifyHint')}
          checked={options.notifySubscribers}
          onChange={(notifySubscribers) => set('notifySubscribers', notifySubscribers)}
          onColor={INK}
        />
        <SwitchField
          label={t('pub.f.synthetic')}
          hint={t('pub.f.syntheticHint')}
          checked={options.syntheticMedia}
          onChange={(syntheticMedia) => onChange({ ...options, syntheticMedia })}
          onColor={INK}
        />
      </FieldGroup>
      <YouTubeLanguages options={options} onChange={onChange} languages={languages} writer={writer} />
      <FieldNotes platform="youtube" />
    </Advanced>
  );
}
