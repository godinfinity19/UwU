'use client';

import { useState } from 'react';

import { useT } from '@/lib/prefs';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

/**
 * A confirmation for an action that cannot be undone. The copy is the caller's
 * — it knows what will actually happen — and the dialog only guarantees the
 * shape: a plain statement, a cancel that is the easy target, and a confirm
 * that waits for the action before closing, so a slow server never looks like
 * a dialog that ignored the click.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  tone = 'danger',
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'danger' | 'neutral';
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width={470}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('action.cancel')}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'solid'}
            icon={tone === 'danger' ? 'trash' : 'check'}
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? t('action.working') : confirmLabel}
          </Button>
        </>
      }
    >
      <p className="break-words text-body leading-relaxed text-ink-700">{body}</p>
    </Modal>
  );
}
