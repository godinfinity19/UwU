'use client';

import { useState, useTransition } from 'react';

import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { keepTyped } from '@/lib/keep-typed';
import { updateOrg } from '@/lib/org/actions';
import { can, type MemberRole, type OrgSummary } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { OrgMark } from '@/components/shell/OrgSwitcher';
import { Card } from '@/components/ui/Card';
import { inputClass } from '@/components/ui/Modal';

/**
 * The organization — the tenant, not the person.
 *
 * The fields are disabled for a role that cannot rename the org, and the server
 * action refuses the same case: both read `can(role, 'org.rename')`. The write
 * itself is the server's alone — since migration 0017 no client role may update
 * `organizations`, so a forged request is refused by Postgres as well.
 */
export function OrgForm({ org, role }: { org: OrgSummary; role: MemberRole }) {
  const t = useT();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const editable = can(role, 'org.rename');
  const roleLabel = t(`role.${role}`);

  return (
    <RevealBlock>
      <Card>
        <form ref={keepTyped} data-done={result?.ok} className="flex flex-col gap-4" action={(fd) => start(async () => setResult(await updateOrg(fd)))}>
          <header className="flex items-center gap-3">
            <OrgMark org={org} size={46} />
            <div className="min-w-0 flex-1">
              <h2 className="text-sub font-semibold text-ink-900">{org.name}</h2>
              <p className="ltr-num truncate font-mono text-mono-lg text-ink-600">
                @{org.slug} · {t('org.members', { n: org.memberCount })}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-ink-100 px-[9px] py-[3px] text-xs font-medium text-ink-600">
              {t('org.form.yourRole', { role: roleLabel })}
            </span>
          </header>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('org.form.name')}</span>
              <input
                name="name"
                required
                disabled={!editable}
                minLength={2}
                maxLength={80}
                defaultValue={org.name}
                className={cn(inputClass, 'disabled:bg-ink-50 disabled:text-ink-500')}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="eyebrow">{t('org.form.slugLabel')}</span>
              <input
                name="slug"
                dir="ltr"
                disabled={!editable}
                defaultValue={org.slug}
                pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
                className={cn(inputClass, 'ltr-num font-mono disabled:bg-ink-50 disabled:text-ink-500')}
              />
            </label>
          </div>

          {editable ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={pending}
                className="h-[38px] brand-fill rounded-full px-5 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97] disabled:opacity-60"
              >
                {pending ? t('action.saving') : t('org.form.save')}
              </button>
              {result ? (
                <p role="status" className={result.ok ? 'text-body text-success-ink' : 'text-body text-critical-ink'}>
                  {t(result.key, result.params)}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">{t('org.form.ownerOnly', { role: roleLabel })}</p>
          )}
        </form>
      </Card>
    </RevealBlock>
  );
}
