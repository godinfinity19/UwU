'use client';

import { useActionState, useEffect } from 'react';
import { useFormStatus } from 'react-dom';

import type { ActionState } from '@/lib/action-result';
import type { EngineId } from '@/lib/engines/registry';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Field, inputClass, Modal } from '@/components/ui/Modal';

import { connectEngine } from './actions';

/**
 * The connect dialog for a built engine. The form posts to one Server Action,
 * the action answers with a message key, and the dialog shows exactly what the
 * server said — a connection that failed its probe is still saved (as `error`)
 * so the person can see it, fix the key and re-test, instead of retyping
 * everything from a blank form.
 */
export function ConnectEngineForm({ engine, open, onClose }: { engine: EngineId; open: boolean; onClose: () => void }) {
  const t = useT();
  const { toast, retry } = useWorkspace();
  const [state, action] = useActionState<ActionState, FormData>(connectEngine, null);
  const name = ENGINE_REGISTRY[engine].name;

  useEffect(() => {
    if (!state) return;
    toast(state.ok ? 'ok' : 'bad', t(state.key, state.params));
    if (state.ok) {
      retry();
      onClose();
    }
    // reason: react to a new server answer only — toast/retry/onClose/t are stable callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <Modal open={open} onClose={onClose} title={t('eng.form.title', { name })} width={520}>
      <form action={action} className="flex flex-col gap-4" autoComplete="off">
        <input type="hidden" name="engine" value={engine} />
        <Field label={t('eng.form.label')} hint={t('eng.form.label.hint')}>
          <input name="label" maxLength={80} placeholder={name} className={inputClass} />
        </Field>
        <Field label={t('eng.form.url')} hint={t('eng.form.url.hint')}>
          <input name="base_url" type="url" required inputMode="url" placeholder="https://n8n.example.com" dir="ltr" className={inputClass} />
        </Field>
        <Field label={t('eng.form.key')} hint={t('eng.form.key.hint')}>
          <input name="api_key" type="password" required autoComplete="new-password" dir="ltr" className={inputClass} />
        </Field>

        {state && !state.ok ? (
          <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-xs text-critical-ink">
            {t(state.key, state.params)}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Submit label={t('eng.form.submit')} />
        </div>
      </form>
    </Modal>
  );
}

function Submit({ label }: { label: string }) {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="solid" icon="link" disabled={pending}>
      {pending ? t('action.working') : label}
    </Button>
  );
}
