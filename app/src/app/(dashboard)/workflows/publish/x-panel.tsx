'use client';

import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { X_POST, X_REPLY_SETTINGS, type XReplySetting } from '@/lib/publishing/options/limits';
import type { XOptions } from '@/lib/publishing/options/types';

import { Advanced } from './advanced';
import { xCount } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, SelectField, SwitchField, TagsField } from './fields';
import { Rise } from './motion';

/**
 * ── A post on X: what its API v2 takes (ADR-120) ─────────────────────────────
 *
 * In front, the post's words and hashtags, counted as X weighs them (most letters one, emoji two, every link 23)
 * against its 280. Folded under "Advanced": who may reply, and the two disclosures X shows on a post, media made with
 * AI and a paid partnership. X's API takes no cover and schedules nothing: a post for later is held by the control
 * plane.
 */

const INK = PLATFORMS.x.ink;

type Options = { options: XOptions; onChange: (next: XOptions) => void };

export function XWords({ options, onChange }: Options) {
  const t = useT();
  return (
    <FieldGroup>
      <Rise index={0}>
        <CountedField
          label={t('pub.f.xText')}
          hint={t('pub.f.xTextHint')}
          value={options.text}
          onChange={(text) => onChange({ ...options, text })}
          max={X_POST.textMax}
          count={xCount(options)}
          multiline
          rows={4}
        />
      </Rise>
      <Rise index={1}>
        <TagsField
          label={t('pub.f.hashtags')}
          placeholder={t('pub.f.hashtagsAdd')}
          kind="hashtag"
          values={options.hashtags}
          onChange={(hashtags) => onChange({ ...options, hashtags })}
          max={X_POST.hashtagsMax}
        />
      </Rise>
    </FieldGroup>
  );
}

/** What an X post can also be set to, folded until it is wanted. */
export function XAdvanced({ options, onChange }: Options) {
  const t = useT();
  return (
    <Advanced hint={t('pub.window.advancedHint.x')}>
      <FieldGroup>
        <SelectField<XReplySetting>
          label={t('pub.f.xReplies')}
          value={options.replySettings}
          onChange={(replySettings) => onChange({ ...options, replySettings })}
          options={X_REPLY_SETTINGS.map((setting) => ({ value: setting, label: t(`pub.x.replies.${setting}`) }))}
        />
        <SwitchField
          label={t('pub.f.aiLabel')}
          hint={t('pub.f.aiLabelHint', { platform: 'X' })}
          checked={options.aiLabel}
          onChange={(aiLabel) => onChange({ ...options, aiLabel })}
          onColor={INK}
        />
        <SwitchField
          label={t('pub.f.xPartnership')}
          hint={t('pub.f.xPartnershipHint')}
          checked={options.partnership}
          onChange={(partnership) => onChange({ ...options, partnership })}
          onColor={INK}
        />
      </FieldGroup>
      <FieldNotes platform="x" />
    </Advanced>
  );
}
