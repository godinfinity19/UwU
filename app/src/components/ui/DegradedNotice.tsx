'use client';

import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Callout } from '@/components/ui/Callout';

/**
 * Says, on the page, when the snapshot is less than the whole truth — a part
 * of the workspace that could not be read, or items that could not be shown —
 * so an empty section is never mistaken for an empty workspace. It says it in
 * the customer's terms: which table, which error and which migration are in
 * the server log (`lib/workspace/load.ts`), never on the page (ADR-087).
 */
export function DegradedNotice() {
  const t = useT();
  const { incomplete, dropped } = useWorkspace();
  if (!incomplete && dropped === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {incomplete ? (
        <Callout icon="alert" tone="warn" title={t('state.incomplete.title')}>
          {t('state.incomplete.body')}
        </Callout>
      ) : null}
      {dropped > 0 ? (
        <Callout icon="info" tone="warn" title={t('state.dropped.title')}>
          {t('state.dropped', { n: dropped })}
        </Callout>
      ) : null}
    </div>
  );
}
