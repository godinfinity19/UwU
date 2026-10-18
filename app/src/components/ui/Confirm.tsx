'use client';

import { DELETE_CAPABILITY, capability } from '@/lib/capability';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { PLATFORM_KEY, type Platform } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Modal } from '@/components/ui/Modal';

/**
 * A confirmation whose wording is **derived**, never fixed.
 *
 * The delete flow is the case that forces this. "This will delete the post from
 * the platform" is true on Facebook and false on the other four, where the post
 * stays up and only the local row disappears. One confirmation string for all
 * five is a lie four times out of five — and it is the kind of lie the user only
 * discovers by going to look.
 *
 * So the copy is computed from the capability registry, which is the same place
 * the button's behaviour comes from. They cannot disagree.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  tone = 'danger',
  note,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'danger' | 'neutral';
  note?: string;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width={470}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'solid'}
            icon={tone === 'danger' ? 'trash' : 'check'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-body leading-relaxed text-ink-700">{body}</p>
      {note ? (
        <Callout icon="info" tone="warn" title="What will actually happen">
          {note}
        </Callout>
      ) : null}
    </Modal>
  );
}

/**
 * The delete copy, computed per platform.
 *
 * Returns both halves separately: what the action does locally (always true),
 * and what it does on the platform (true only where the capability is live).
 */
export function deleteCopyFor(platform: Platform): {
  bodyKey: MessageKey;
  noteKey: MessageKey;
  labelKey: MessageKey;
  params: { name: MessageKey };
} {
  const removesRemotely = capability(DELETE_CAPABILITY[platform]).state === 'live';
  const params = { name: PLATFORM_KEY[platform] } as const;

  /* A plain function cannot call a hook, so it returns keys and the caller
     resolves them. That is the right shape anyway: the copy depends on the
     capability, not on the reader's language. */
  return removesRemotely
    ? { labelKey: 'action.deleteFrom', bodyKey: 'clip.deleteRemote', noteKey: 'clip.deleteRemoteNote', params }
    : { labelKey: 'action.removeHere', bodyKey: 'clip.deleteLocal', noteKey: 'clip.deleteLocalNote', params };
}
