'use client';

import { useT } from '@/lib/prefs';
import { SNAPCHAT, SNAPCHAT_KINDS, SNAPCHAT_LOCALES, SNAPCHAT_STORY_DAYS, type SnapchatLocale } from '@/lib/publishing/options/limits';
import type { SnapchatOptions } from '@/lib/publishing/options/types';
import { Pills } from '@/components/ui/Pills';

import { Advanced } from './advanced';
import { snapchatCount } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, LinkField, SelectField, TagsField } from './fields';
import { Rise } from './motion';

/**
 * ── A snap on a Snapchat public profile: what its API takes (ADR-119) ────────
 *
 * In front, whether it goes as a Spotlight (kept on the profile and shown in Spotlight after Snapchat's review, with
 * words of up to 160 characters) or a Story (on the profile's Story for its days, with no words). Folded under
 * "Advanced": the language a Spotlight's words are in, and a link a viewer opens from the snap. Snapchat's API takes
 * no cover and schedules nothing: a snap for later is held by the control plane.
 */

type Options = { options: SnapchatOptions; onChange: (next: SnapchatOptions) => void };

export function SnapchatWords({ options, onChange }: Options) {
  const t = useT();
  const set = <K extends keyof SnapchatOptions>(key: K, value: SnapchatOptions[K]): void => onChange({ ...options, [key]: value });
  return (
    <FieldGroup>
      <Rise index={0}>
        <Pills
          legend={t('pub.f.snapKind')}
          value={options.kind}
          options={SNAPCHAT_KINDS.map((kind) => ({ value: kind, label: t(`pub.snapchat.kind.${kind}`) }))}
          onChange={(kind) => set('kind', kind)}
          hint={t(`pub.snapchat.kindHint.${options.kind}`)}
        />
      </Rise>
      {options.kind === 'spotlight' ? (
        <>
          <Rise index={1}>
            <CountedField
              label={t('pub.f.description')}
              value={options.description}
              onChange={(description) => set('description', description)}
              max={SNAPCHAT.descriptionMax}
              count={snapchatCount(options)}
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
              max={SNAPCHAT.hashtagsMax}
            />
          </Rise>
        </>
      ) : (
        <Rise index={1}>
          <Pills
            legend={t('pub.f.storyDays')}
            value={options.storyDays}
            options={SNAPCHAT_STORY_DAYS.map((days) => ({ value: days, label: t('pub.snapchat.days', { n: days }) }))}
            onChange={(storyDays) => set('storyDays', storyDays)}
            hint={t('pub.snapchat.storyNoWords')}
          />
        </Rise>
      )}
    </FieldGroup>
  );
}

/** What a snap can also be set to, folded until it is wanted. */
export function SnapchatAdvanced({ options, onChange }: Options) {
  const t = useT();
  return (
    <Advanced hint={t('pub.window.advancedHint.snapchat')}>
      <FieldGroup>
        {options.kind === 'spotlight' ? (
          <SelectField<SnapchatLocale>
            label={t('pub.f.snapLocale')}
            value={options.locale}
            onChange={(locale) => onChange({ ...options, locale })}
            options={SNAPCHAT_LOCALES.map((locale) => ({ value: locale, label: t(`pub.snapchat.locale.${locale}`) }))}
          />
        ) : null}
        <LinkField label={t('pub.f.link')} hint={t('pub.f.linkHint')} value={options.link} onChange={(link) => onChange({ ...options, link })} max={SNAPCHAT.linkMax} />
      </FieldGroup>
      <FieldNotes platform="snapchat" />
    </Advanced>
  );
}
