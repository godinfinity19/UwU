'use client';

import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';

import type { ActionState } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { ENGINE_ORDER, ENGINE_REGISTRY, isBuiltEngine, type BuiltEngineId } from '@/lib/engines/registry';
import { MAKE_ZONES, makeZoneUrl } from '@/lib/make/zones';
import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { EngineMark } from '@/components/ui/EngineMark';
import { Field, inputClass, Modal } from '@/components/ui/Modal';

import { connectEngine } from './actions';

/** The engines a person can connect today, in registry order. */
export const CONNECTABLE: readonly BuiltEngineId[] = ENGINE_ORDER.filter(isBuiltEngine);

/**
 * Where an engine lives, as the form asks for it. n8n can be anywhere, so it
 * is a URL; Make lives in one of six published zones, so it is a choice — a
 * non-technical owner picks "eu1.make.com" instead of guessing which part of
 * their browser's address bar we want. The server re-checks both
 * (`resolveBaseUrl`); the form only makes the right answer the easy one.
 *
 * Keyed by `BuiltEngineId`: flipping an engine to built without saying how it
 * is addressed does not compile.
 */
type AddressInput = { kind: 'url'; placeholder: string } | { kind: 'zone' };

const ADDRESS: Record<BuiltEngineId, AddressInput> = {
  n8n: { kind: 'url', placeholder: 'https://n8n.example.com' },
  make: { kind: 'zone' },
};

/**
 * The connect dialog for a built engine. The form posts to one Server Action,
 * the action answers with a message key, and the dialog shows exactly what the
 * server said. A connection that failed its test is still saved (as `error`)
 * so the person sees it on the page; submitting again from the open dialog
 * with a corrected key repairs that same row (ISSUES `BUG-5`).
 *
 * `choosable` adds the engine choice on top — the page header's "Connect an
 * engine" does not know which one the person means; an engine's own card does.
 */
export function ConnectEngineForm({
  engine: initial,
  choosable = false,
  open,
  onClose,
}: {
  engine: BuiltEngineId;
  choosable?: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { toast, retry } = useWorkspace();
  const [state, action] = useActionState<ActionState, FormData>(connectEngine, null);
  const [engine, setEngine] = useState<BuiltEngineId>(initial);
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
    <Modal open={open} onClose={onClose} title={choosable ? t('action.connectEngine') : t('eng.form.title', { name })} width={520}>
      <form action={action} className="flex flex-col gap-4" autoComplete="off">
        {choosable && CONNECTABLE.length > 1 ? (
          <EngineChoice value={engine} onChange={setEngine} />
        ) : (
          <input type="hidden" name="engine" value={engine} />
        )}
        <Field label={t('eng.form.label')} hint={t('eng.form.label.hint')}>
          <input name="label" maxLength={80} placeholder={name} className={inputClass} />
        </Field>
        <AddressField engine={engine} />
        <Field label={t(`eng.form.key.${engine}`)} hint={t(`eng.form.key.hint.${engine}`)}>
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

/** Native radios — arrow keys, focus and the form value come from the platform, not from us. */
function EngineChoice({ value, onChange }: { value: BuiltEngineId; onChange: (next: BuiltEngineId) => void }) {
  const t = useT();
  return (
    <fieldset>
      <legend className="eyebrow mb-2 block">{t('eng.form.engine')}</legend>
      <div className="grid grid-cols-2 gap-2">
        {CONNECTABLE.map((id) => (
          <label
            key={id}
            className={cn(
              'glass-tile flex cursor-pointer items-center gap-2.5 rounded-in px-3 py-2.5 transition-shadow duration-150 ease-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40',
              value === id ? 'ring-2 ring-brand-500/60' : 'hover:ring-1 hover:ring-ink-300',
            )}
          >
            <input type="radio" name="engine" value={id} checked={value === id} onChange={() => onChange(id)} className="sr-only" />
            <EngineMark id={id} size={28} />
            <span className="text-body font-semibold text-ink-900">
              <bdi>{ENGINE_REGISTRY[id].name}</bdi>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function AddressField({ engine }: { engine: BuiltEngineId }) {
  const t = useT();
  const input = ADDRESS[engine];
  return (
    <Field label={t(`eng.form.url.${engine}`)} hint={t(`eng.form.url.hint.${engine}`)}>
      {input.kind === 'url' ? (
        <input name="base_url" type="url" required inputMode="url" placeholder={input.placeholder} dir="ltr" className={inputClass} />
      ) : (
        <select name="base_url" required defaultValue={makeZoneUrl(MAKE_ZONES[0])} dir="ltr" className={inputClass}>
          {MAKE_ZONES.map((zone) => (
            <option key={zone} value={makeZoneUrl(zone)}>
              {zone}
            </option>
          ))}
        </select>
      )}
    </Field>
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
