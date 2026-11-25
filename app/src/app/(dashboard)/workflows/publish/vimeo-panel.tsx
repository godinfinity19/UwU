'use client';

import { useT } from '@/lib/prefs';
import { VIMEO, VIMEO_COMMENTS, VIMEO_LICENSES, VIMEO_PRIVACY, type VimeoLicense, type VimeoPrivacy } from '@/lib/publishing/options/limits';
import type { VimeoOptions } from '@/lib/publishing/options/types';
import { Pills } from '@/components/ui/Pills';

import { Advanced } from './advanced';
import { CountedField, FieldGroup, FieldNotes, SelectField } from './fields';
import { Rise } from './motion';

/**
 * ── A video on Vimeo: what its API takes (ADR-136) ───────────────────────────
 *
 * In front, what Vimeo's own upload asks first: the title (required, up to 128 characters), the description, and who
 * can watch (anyone, anyone with the link, or the owner alone; Unlisted is for paid plans, so it is greyed, with why,
 * where a Vimeo account turned on is on a free one). Folded under "Advanced": who can comment, and the Creative Commons
 * licence, none until one is chosen. Vimeo's API schedules nothing, so a video for later is uploaded at its time with
 * what was chosen, and the visibility says so while the window schedules.
 */

type Options = { options: VimeoOptions; onChange: (next: VimeoOptions) => void };

/** The licence list's value for no licence: the list holds a string, and the options keep null. */
const NO_LICENSE = 'none';
type LicenseChoice = VimeoLicense | typeof NO_LICENSE;

export function VimeoWords({
  options,
  onChange,
  scheduled,
  views,
}: Options & {
  /** the window publishes later: the control plane uploads the video at its time, as it was chosen */
  scheduled: boolean;
  /** the privacy views every Vimeo account turned on allows (`vimeo-views.ts`) */
  views: readonly VimeoPrivacy[];
}) {
  const t = useT();
  const set = <K extends keyof VimeoOptions>(key: K, value: VimeoOptions[K]): void => onChange({ ...options, [key]: value });
  const privacyHint = (): string => {
    // a view that cannot be chosen says why first, as every greyed choice in this window does
    if (!views.includes('unlisted')) return t('pub.err.vimeoUnlisted');
    return scheduled ? t('pub.f.vimeoScheduledHint') : t(`pub.vimeo.privacyHint.${options.view}`);
  };
  return (
    <FieldGroup>
      <Rise index={0}>
        <CountedField label={t('pub.f.title')} hint={t('pub.f.vimeoTitleHint')} value={options.name} onChange={(name) => set('name', name)} max={VIMEO.nameMax} />
      </Rise>
      <Rise index={1}>
        <CountedField
          label={t('pub.f.description')}
          value={options.description}
          onChange={(description) => set('description', description)}
          max={VIMEO.descriptionMax}
          multiline
          rows={4}
        />
      </Rise>
      <Rise index={2}>
        <Pills
          legend={t('pub.f.visibility')}
          value={options.view}
          options={VIMEO_PRIVACY.map((view) => ({ value: view, label: t(`pub.vimeo.privacy.${view}`), disabled: !views.includes(view) }))}
          onChange={(view) => set('view', view)}
          hint={privacyHint()}
        />
      </Rise>
    </FieldGroup>
  );
}

/** What a Vimeo video can also be set to, folded until it is wanted. */
export function VimeoAdvanced({ options, onChange }: Options) {
  const t = useT();
  const licenses: readonly LicenseChoice[] = [NO_LICENSE, ...VIMEO_LICENSES];
  return (
    <Advanced hint={t('pub.window.advancedHint.vimeo')}>
      <FieldGroup>
        <Pills
          legend={t('pub.f.vimeoComments')}
          value={options.comments}
          options={VIMEO_COMMENTS.map((comments) => ({ value: comments, label: t(`pub.vimeo.comments.${comments}`) }))}
          onChange={(comments) => onChange({ ...options, comments })}
        />
        <SelectField<LicenseChoice>
          label={t('pub.f.license')}
          hint={t('pub.f.licenseHint')}
          value={options.license ?? NO_LICENSE}
          onChange={(choice) => onChange({ ...options, license: choice === NO_LICENSE ? null : choice })}
          options={licenses.map((choice) => ({ value: choice, label: t(`pub.vimeo.license.${choice}`) }))}
        />
      </FieldGroup>
      <FieldNotes platform="vimeo" />
    </Advanced>
  );
}
