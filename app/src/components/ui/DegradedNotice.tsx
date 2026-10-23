'use client';

import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Callout } from '@/components/ui/Callout';

/**
 * Says, on the page, when the snapshot is less than the whole truth: a table
 * that is not migrated yet, a read that failed, rows that did not match the
 * schema. Silence here is how a missing migration looks like an empty workspace.
 */
export function DegradedNotice() {
  const t = useT();
  const { degraded, failed, dropped } = useWorkspace();
  if (degraded.length === 0 && failed.length === 0 && dropped === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {degraded.length > 0 ? (
        <Callout icon="info" tone="warn" title={t('state.degraded.title')}>
          {t('state.degraded.body', { tables: degraded.join(', ') })}
        </Callout>
      ) : null}
      {failed.map((f) => (
        <Callout key={f.table} icon="alert" tone="bad" title={t('state.failed.title')}>
          {t('state.failed.body', { table: f.table, message: f.message })}
        </Callout>
      ))}
      {dropped > 0 ? (
        <Callout icon="info" tone="warn" title={t('state.failed.title')}>
          {t('state.dropped', { n: dropped })}
        </Callout>
      ) : null}
    </div>
  );
}
