'use client';

import { useT } from '@/lib/prefs';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { Started } from './started';

/**
 * The window of a run already started: it opens as one starts, and again wherever the run is asked for, on where it
 * stands, its upload among it (`Started`).
 */
export function LastScreen({ runId, count, onClose, onAnother }: { runId: string; count: number; onClose: () => void; onAnother: () => void }) {
  const t = useT();
  return (
    <Modal
      open
      onClose={onClose}
      title={t('runsetup.started.video')}
      width={720}
      tall
      footer={
        <>
          <Button variant="ghost" icon="plus" onClick={onAnother}>
            {t('runsetup.started.another')}
          </Button>
          <ButtonLink href="/runs" icon="activity">
            {t('runsetup.started.follow')}
          </ButtonLink>
          <Button variant="solid" onClick={onClose}>
            {t('runsetup.started.done')}
          </Button>
        </>
      }
    >
      <Started runId={runId} count={count} />
    </Modal>
  );
}
