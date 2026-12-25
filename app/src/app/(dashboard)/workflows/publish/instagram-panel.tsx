'use client';

import { cn } from '@/lib/cn';
import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { INSTAGRAM, TRIAL_MODES, type TrialMode } from '@/lib/publishing/options/limits';
import type { InstagramOptions } from '@/lib/publishing/options/types';
import { Button } from '@/components/ui/Button';

import { Advanced } from './advanced';
import { instagramCounts } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, SelectField, SwitchField, TagsField } from './fields';
import { Rise } from './motion';

/**
 * ── A Reel on Instagram: everything its API takes (ADR-117) ──────────────────
 *
 * In front, its caption and hashtags, counted as Instagram counts them (characters, hashtags and mentions). Folded
 * under "Advanced": the feed, collaborators, people tagged, the audio's name, a trial for people who do not follow
 * the account yet, and the AI label. The cover's frame is its own step. Instagram's API schedules nothing: the
 * window's time is kept by the control plane.
 */

const INK = PLATFORMS.instagram.ink;

type Options = { options: InstagramOptions; onChange: (next: InstagramOptions) => void };

/** The words an Instagram Reel goes with, and the Facebook words copied in one press when a Page is on too. */
export function InstagramWords({
  options,
  onChange,
  facebookWords,
}: Options & {
  /** the Facebook words, when a Facebook account is on too */
  facebookWords: { readonly description: string; readonly hashtags: readonly string[] } | null;
}) {
  const t = useT();
  const set = <K extends keyof InstagramOptions>(key: K, value: InstagramOptions[K]): void => onChange({ ...options, [key]: value });
  const counts = instagramCounts(options);
  const copyable = facebookWords !== null && (facebookWords.description.trim() !== '' || facebookWords.hashtags.length > 0) ? facebookWords : null;

  return (
    <FieldGroup>
      <Rise index={0}>
        <CountedField
          label={t('pub.f.caption')}
          value={options.caption}
          onChange={(caption) => set('caption', caption)}
          max={INSTAGRAM.captionMax}
          count={counts.characters}
          multiline
          rows={4}
        />
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className={cn('font-mono text-mono-sm tabular-nums', counts.mentions > INSTAGRAM.mentionsMax ? 'font-semibold text-critical-ink' : 'text-ink-600')}>
            {t('pub.f.mentionsCount', { n: counts.mentions, max: INSTAGRAM.mentionsMax })}
          </span>
          {copyable ? (
            <Button
              size="sm"
              variant="ghost"
              icon="layers"
              onClick={() => onChange({ ...options, caption: copyable.description, hashtags: copyable.hashtags.slice(0, INSTAGRAM.hashtagsMax) })}
            >
              {t('pub.f.copyFrom', { platform: 'Facebook' })}
            </Button>
          ) : null}
        </div>
      </Rise>
      <Rise index={1}>
        <TagsField
          label={t('pub.f.hashtags')}
          placeholder={t('pub.f.hashtagsAdd')}
          kind="hashtag"
          values={options.hashtags}
          onChange={(hashtags) => set('hashtags', hashtags)}
          max={INSTAGRAM.hashtagsMax}
        />
      </Rise>
    </FieldGroup>
  );
}

/** What an Instagram Reel can also be set to, folded until it is wanted. */
export function InstagramAdvanced({ options, onChange }: Options) {
  const t = useT();
  const set = <K extends keyof InstagramOptions>(key: K, value: InstagramOptions[K]): void => onChange({ ...options, [key]: value });
  return (
    <Advanced hint={t('pub.window.advancedHint.instagram')}>
      <FieldGroup>
        <SwitchField
          label={t('pub.f.shareToFeed')}
          hint={t('pub.f.shareToFeedHint')}
          checked={options.shareToFeed}
          onChange={(shareToFeed) => set('shareToFeed', shareToFeed)}
          onColor={INK}
        />
        <TagsField
          label={t('pub.f.collaborators')}
          hint={t('pub.f.collaboratorsHint')}
          placeholder={t('pub.f.handleAdd')}
          kind="handle"
          values={options.collaborators}
          onChange={(collaborators) => set('collaborators', collaborators)}
          max={INSTAGRAM.collaboratorsMax}
        />
        <TagsField
          label={t('pub.f.peopleTags')}
          placeholder={t('pub.f.handleAdd')}
          kind="handle"
          values={options.peopleTags}
          onChange={(peopleTags) => set('peopleTags', peopleTags)}
          max={INSTAGRAM.peopleTagsMax}
        />
        <CountedField
          label={t('pub.f.audioName')}
          hint={t('pub.f.audioNameHint')}
          value={options.audioName}
          onChange={(audioName) => set('audioName', audioName)}
          max={INSTAGRAM.audioNameMax}
        />
      </FieldGroup>
      <FieldGroup>
        <SelectField<TrialMode>
          label={t('pub.f.trial')}
          value={options.trial}
          onChange={(trial) => set('trial', trial)}
          options={TRIAL_MODES.map((mode) => ({ value: mode, label: t(`pub.trial.${mode}`) }))}
        />
        <SwitchField
          label={t('pub.f.aiLabel')}
          hint={t('pub.f.aiLabelHint', { platform: 'Instagram' })}
          checked={options.aiLabel}
          onChange={(aiLabel) => set('aiLabel', aiLabel)}
          onColor={INK}
        />
      </FieldGroup>
      <FieldNotes platform="instagram" />
    </Advanced>
  );
}
