'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { inviteMember } from '@/lib/org/actions';
import { can, MEMBER_ROLES, type MemberRole } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Confirm';
import { Field, inputClass, Modal } from '@/components/ui/Modal';

/**
 * Every overlay in the product, mounted once beside the shell: the invite
 * dialog, the generic confirmation, and a polite live region that reads each
 * toast to assistive tech (the mascot popup carries it visually).
 */
export function Overlays({ role }: { role: MemberRole }) {
  const { overlay, closeOverlay, toasts } = useWorkspace();
  const latest = toasts[toasts.length - 1];

  return (
    <>
      {overlay.kind === 'invite' ? <InviteDialog role={role} onClose={closeOverlay} /> : null}
      {overlay.kind === 'confirm' ? (
        <ConfirmDialog
          open
          onClose={closeOverlay}
          onConfirm={overlay.onConfirm}
          title={overlay.title}
          body={overlay.body}
          confirmLabel={overlay.confirmLabel}
          tone={overlay.tone}
        />
      ) : null}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {latest ? latest.text : ''}
      </div>
    </>
  );
}

const INVITABLE_ROLES: readonly MemberRole[] = MEMBER_ROLES.filter((r) => r !== 'owner');

function InviteDialog({ role, onClose }: { role: MemberRole; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const { toast } = useWorkspace();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const allowed = can(role, 'org.invite');

  const submit = (fd: FormData) => {
    setError(null);
    start(async () => {
      const res = await inviteMember(fd);
      if (res.ok) {
        toast('ok', res.message);
        router.refresh();
        onClose();
      } else {
        setError(res.message);
      }
    });
  };

  return (
    <Modal open onClose={onClose} title={t('action.invite')} width={460}>
      {allowed ? (
        <form action={submit} className="flex flex-col gap-4">
          <Field label={t('team.email')}>
            <input name="email" type="email" required autoComplete="off" className={inputClass} />
          </Field>
          <Field label={t('team.role')}>
            <select name="role" defaultValue="member" className={inputClass}>
              {INVITABLE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`role.${r}`)}
                </option>
              ))}
            </select>
          </Field>
          {error ? (
            <p role="alert" className="text-xs text-critical-ink">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={pending}>
              {t('action.cancel')}
            </Button>
            <Button type="submit" variant="solid" icon="send" disabled={pending}>
              {pending ? t('action.working') : t('action.invite')}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-body text-ink-600">{t('err.forbidden')}</p>
      )}
    </Modal>
  );
}
