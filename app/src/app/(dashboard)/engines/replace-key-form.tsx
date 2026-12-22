'use client';

import type { BuiltEngineId } from '@/lib/engines/registry';
import { useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Field, inputClass, Modal } from '@/components/ui/Modal';

import { replaceEngineKey } from './actions';
import { useEngineForm } from './use-engine-form';

/**
 * A new key for a connection that already exists — a rotated n8n key, or a
 * Make token with `scenarios:write` added (ISSUES `PRD-12`). The address is not
 * a field: the key goes only where the connection already points, and the
 * server keeps the old key unless the engine accepts the new one. The dialog
 * shows exactly what the server answered. Mounted only while open, so every
 * opening starts without the last attempt's answer.
 */
export function ReplaceKeyForm({
  connection,
  engine,
  host,
  onClose,
}: {
  connection: EngineConnection;
  engine: BuiltEngineId;
  host: string;
  onClose: () => void;
}) {
  const t = useT();
  const { toast } = useWorkspace();
  const { answer, trying, submit } = useEngineForm(replaceEngineKey, {
    onAnswer: (said) => {
      if (said.ok) toast('ok', t(said.key, said.params));
    },
    onClose,
  });

  return (
    <Modal open onClose={onClose} title={t('eng.key.title', { label: isolate(connection.label) })} width={500}>
      <form onSubmit={submit} className="flex flex-col gap-4" autoComplete="off">
        <input type="hidden" name="connection_id" value={connection.id} />
        <p className="text-body leading-relaxed text-ink-700">{t('eng.key.body', { host: isolate(host) })}</p>
        <Field label={t(`eng.form.key.${engine}`)} hint={t(`eng.form.key.hint.${engine}`)}>
          <input name="api_key" type="password" required autoComplete="new-password" dir="ltr" className={inputClass} />
        </Field>

        {answer && !answer.ok ? (
          <p role="alert" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-xs text-critical-ink">
            {t(answer.key, answer.params)}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button type="submit" variant="solid" icon="key" disabled={trying}>
            {trying ? t('action.working') : t('eng.key.submit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
