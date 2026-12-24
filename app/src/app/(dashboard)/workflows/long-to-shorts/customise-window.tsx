'use client';

import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import type { SetupDraft } from './setup-model';
import type { AccountsState, Change } from './setup-parts';
import { PublishingStep } from './setup-publishing-step';
import { ProcessingStep } from './setup-steps';

/**
 * ── The Customise window ────────────────────────────────────────────────────
 *
 * How the clips, or stories, are made and where they are meant to go, in one
 * window with no steps: the processing and the publishing, one above the other.
 * A change is kept as it is made (`customise-model.ts`), so Done only closes.
 */
export function CustomiseWindow({
  format,
  draft,
  onChange,
  accounts,
  onClose,
}: {
  format: RunFormat;
  draft: SetupDraft;
  onChange: Change;
  accounts: AccountsState;
  onClose: () => void;
}) {
  const t = useT();
  const madeId = useSteadyId();
  const goId = useSteadyId();
  const stories = format === 'stories';

  return (
    <Modal
      open
      onClose={onClose}
      title={t('lts.customise.title')}
      width={720}
      tall
      footer={
        <Button variant="solid" onClick={onClose}>
          {t('lts.customise.done')}
        </Button>
      }
    >
      <div className="flex flex-col gap-8">
        <section aria-labelledby={madeId} className="flex flex-col gap-4">
          <h3 id={madeId} className="text-lead font-semibold text-ink-900">
            {t(stories ? 'runsetup.proc.title.storyx' : 'runsetup.proc.title')}
          </h3>
          <ProcessingStep draft={draft} onChange={onChange} />
        </section>
        <section aria-labelledby={goId} className="flex flex-col gap-4">
          <h3 id={goId} className="text-lead font-semibold text-ink-900">
            {t(stories ? 'runsetup.pub.title.storyx' : 'runsetup.pub.title')}
          </h3>
          <PublishingStep draft={draft} onChange={onChange} accounts={accounts} />
        </section>
      </div>
    </Modal>
  );
}
