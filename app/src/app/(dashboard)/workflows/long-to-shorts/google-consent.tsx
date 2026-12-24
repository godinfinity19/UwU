'use client';

import { useState } from 'react';

import { fail, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { isFromEarlierBuild } from '@/lib/stale-build';
import { isolate } from '@/lib/text';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

import { useClipsSource } from '../clips-source';

const POINTS = [
  { key: 'google.consent.what', icon: 'film' },
  { key: 'google.consent.use', icon: 'scissors' },
  { key: 'google.consent.wait', icon: 'clock' },
  { key: 'google.consent.long', icon: 'lock' },
  { key: 'google.consent.account', icon: 'info' },
] as const satisfies readonly { readonly key: MessageKey; readonly icon: IconName }[];

/** The video the consent is asked for: its row, and the name of the channel it is on. */
export type ConsentFor = { readonly videoRowId: string; readonly channel: string };

/**
 * What Google will hand over and why, before anything of Google's opens (ADR-215): Google's own policy asks an app to
 * say it right before the consent. Only the button here opens Google's dialog, which comes back to the picked video.
 */
export function GoogleConsent({ video, onClose }: { video: ConsentFor; onClose: () => void }) {
  const t = useT();
  const { google } = useClipsSource();
  const mayAgree = can(useRole(), 'publishing.manage');
  const [isLeaving, setIsLeaving] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const agree = async (): Promise<void> => {
    if (isLeaving) return;
    setIsLeaving(true);
    setFailure(null);
    try {
      const answer = await google.agree(video.videoRowId);
      if (answer.ok) {
        // the button stays busy: the page is on its way to Google
        window.location.assign(answer.value.url);
        return;
      }
      setFailure(answer);
    } catch (error) {
      setFailure(fail(isFromEarlierBuild(error) ? 'err.stale.body' : 'clips.err.engine'));
    }
    setIsLeaving(false);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('google.consent.title')}
      sub={t('google.consent.lead')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          {mayAgree ? (
            <Button variant="solid" icon="external" aria-busy={isLeaving || undefined} onClick={() => void agree()}>
              {t(isLeaving ? 'action.working' : 'google.consent.go')}
            </Button>
          ) : null}
        </>
      }
    >
      <ul className="flex flex-col gap-3">
        {POINTS.map(({ key, icon }) => (
          <li key={key} className="flex items-start gap-3 text-body leading-relaxed text-ink-700">
            <Icon name={icon} size={16} className="mt-1 shrink-0 text-ink-500" />
            <span className="min-w-0">{t(key, { channel: isolate(video.channel) })}</span>
          </li>
        ))}
      </ul>
      {mayAgree ? null : <p className="sheet-note mt-4 px-3.5 py-3 text-body text-ink-700">{t('google.consent.ask')}</p>}
      {failure ? (
        <p role="alert" className="mt-4 text-body text-critical-ink">
          {t(failure.key, failure.params)}
        </p>
      ) : null}
    </Modal>
  );
}
