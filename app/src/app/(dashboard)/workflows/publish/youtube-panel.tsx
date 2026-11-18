'use client';

import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { YOUTUBE, YOUTUBE_PRIVACY } from '@/lib/publishing/options/limits';
import type { YouTubeOptions } from '@/lib/publishing/options/types';
import { Pills } from '@/components/ui/Pills';

import { Advanced } from './advanced';
import { Agreement, AgreementLink } from './agreement';
import { youtubeCounts } from './draft';
import { CountedField, FieldGroup, FieldNotes, SwitchField, TagsField } from './fields';
import { Rise } from './motion';

/**
 * ── A video on YouTube: what its Data API takes (ADR-118) ────────────────────
 *
 * In front, what YouTube's own upload asks first: the title (required), the description counted in bytes as YouTube
 * counts it (an Arabic letter takes two), the tags, who can watch, and whether it is made for children (YouTube asks
 * every video); then what publishing agrees to, YouTube's Terms of Service, which its API Services policies ask the
 * product to link. A vertical clip of 3 minutes or less shows as a Short by itself. Folded under "Advanced": altered or
 * synthetic content. YouTube publishes a scheduled video as public at its time, so the visibility says so while the
 * window schedules.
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
  /** the window publishes later: YouTube holds the video private until its time, then makes it public */
  scheduled: boolean;
}) {
  const t = useT();
  const set = <K extends keyof YouTubeOptions>(key: K, value: YouTubeOptions[K]): void => onChange({ ...options, [key]: value });
  const counts = youtubeCounts(options);
  const shown = scheduled ? 'public' : options.privacy;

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
          label={t('pub.f.tags')}
          hint={t('pub.f.tagsHint', { n: counts.tagsChars, max: YOUTUBE.tagsCharsMax })}
          placeholder={t('pub.f.tagsAdd')}
          kind="youtube"
          values={options.tags}
          onChange={(tags) => set('tags', tags)}
          max={YOUTUBE.tagsMax}
        />
      </Rise>
      <Rise index={3}>
        <Pills
          legend={t('pub.f.visibility')}
          value={shown}
          options={YOUTUBE_PRIVACY.map((privacy) => ({ value: privacy, label: t(`pub.youtube.privacy.${privacy}`), disabled: scheduled && privacy !== 'public' }))}
          onChange={(privacy) => set('privacy', privacy)}
          hint={scheduled ? t('pub.f.youtubeScheduledPublic') : t(`pub.youtube.privacyHint.${shown}`)}
        />
      </Rise>
      <Rise index={4}>
        <SwitchField
          label={t('pub.f.madeForKids')}
          hint={t('pub.f.madeForKidsHint')}
          checked={options.madeForKids}
          onChange={(madeForKids) => set('madeForKids', madeForKids)}
          onColor={INK}
        />
      </Rise>
      <Rise index={5}>
        <YouTubeAgreement />
      </Rise>
    </FieldGroup>
  );
}

/** What a YouTube video can also be set to, folded until it is wanted. */
export function YouTubeAdvanced({ options, onChange }: Options) {
  const t = useT();
  return (
    <Advanced hint={t('pub.window.advancedHint.youtube')}>
      <FieldGroup>
        <SwitchField
          label={t('pub.f.synthetic')}
          hint={t('pub.f.syntheticHint')}
          checked={options.syntheticMedia}
          onChange={(syntheticMedia) => onChange({ ...options, syntheticMedia })}
          onColor={INK}
        />
      </FieldGroup>
      <FieldNotes platform="youtube" />
    </Advanced>
  );
}
