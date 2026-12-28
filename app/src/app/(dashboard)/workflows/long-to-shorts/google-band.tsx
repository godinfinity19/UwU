'use client';

import { useState } from 'react';

import type { Failure } from '@/lib/action-result';
import type { ConsentOutcome, GoogleGrant, GoogleWait } from '@/lib/google-way/view';
import { fullDate } from '@/lib/format';
import { useOwnClock } from '@/lib/own-clock';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { isolate } from '@/lib/text';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Confirm';
import { Icon } from '@/components/ui/Icon';

import type { GoogleWay } from './use-google-way';

/**
 * ── What Google hands over, under the one field (ADR-215) ───────────────────
 *
 * Nothing at all until there is something to say: how the person came back from Google's dialog, each video that waits
 * with what it waits for and until when, one that will not come with why and the way to add its file, and the
 * permission itself with the way to end it. A video leaves the list as its run begins.
 */
export function GoogleBand({ way, said, onAddFile }: { way: GoogleWay; said: ConsentOutcome | null; onAddFile: () => void }) {
  const t = useT();
  const titleId = useSteadyId();
  const mayStop = can(useRole(), 'publishing.manage');
  const [leaving, setLeaving] = useState<GoogleGrant | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const { grants, waits } = way.view ?? { grants: [], waits: [] };
  if (!said && grants.length === 0 && waits.length === 0) return null;

  return (
    <section aria-labelledby={titleId} className="mt-4 flex flex-col gap-3 border-t border-ink-150 pt-4">
      <h3 id={titleId} className="text-card font-semibold text-ink-900">
        {t('google.waits.title')}
      </h3>
      {said ? (
        <p role="status" className={said === 'given' ? 'text-body text-success-ink' : 'text-body text-critical-ink'}>
          {t(`google.said.${said}`)}
        </p>
      ) : null}
      {waits.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {waits.map((wait) => (
            <Wait key={wait.jobId} wait={wait} onAddFile={onAddFile} />
          ))}
        </ul>
      ) : null}
      {waits.some((wait) => wait.standing.kind !== 'stopped') ? <p className="text-xs text-ink-600">{t('google.waits.close')}</p> : null}
      {grants.map((grant) => (
        <Grant key={grant.channelId} grant={grant} onStop={mayStop ? () => setLeaving(grant) : null} />
      ))}
      {failure ? (
        <p role="alert" className="text-body text-critical-ink">
          {t(failure.key, failure.params)}
        </p>
      ) : null}
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        onConfirm={async () => setFailure(leaving ? await way.stop(leaving.channelId) : null)}
        title={t('google.leave.title')}
        body={t('google.leave.body')}
        confirmLabel={t('google.leave.confirm')}
      />
    </section>
  );
}

/** One video that waits, or that will not come this way. */
function Wait({ wait, onAddFile }: { wait: GoogleWait; onAddFile: () => void }) {
  const t = useT();
  const ownClock = useOwnClock(useLocale());
  const { standing } = wait;
  const name = wait.title || t('lts.channel.untitled');
  // A sentence that names an hour waits for the reader's clock: undefined while there is an hour to say and no clock yet.
  const when = standing.kind === 'stopped' || !standing.until ? '' : ownClock?.full(standing.until);
  const words = standing.kind === 'stopped' ? t(standing.why) : when === undefined ? null : t(`google.wait.${standing.kind}`, { when: isolate(when) });
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-in border border-ink-150 bg-white/70 p-3">
      <Icon name={standing.kind === 'stopped' ? 'alert' : 'clock'} size={18} className="shrink-0 text-ink-500" />
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p dir="auto" className="align-page truncate text-body font-semibold text-ink-900">
          {name}
        </p>
        <p className="text-xs leading-relaxed text-ink-600">{words}</p>
      </div>
      {standing.kind === 'stopped' ? (
        <Button size="sm" variant="tonal" icon="upload" onClick={onAddFile}>
          {t('google.waits.add')}
          <span className="sr-only">
            {' — '}
            <bdi>{name}</bdi>
          </span>
        </Button>
      ) : null}
    </li>
  );
}

/** The permission for one channel, and the way to end it for whoever may. */
function Grant({ grant, onStop }: { grant: GoogleGrant; onStop: (() => void) | null }) {
  const t = useT();
  const locale = useLocale();
  const channel = isolate(grant.channel);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 text-xs text-ink-600">
        {grant.until ? t('google.grant.until', { channel, when: isolate(fullDate(grant.until, locale)) }) : t('google.grant.open', { channel })}
      </p>
      {onStop ? (
        <Button size="sm" variant="ghost" data-opens="google-stop" onClick={onStop}>
          {t('google.grant.stop')}
          <span className="sr-only">
            {' — '}
            <bdi>{grant.channel}</bdi>
          </span>
        </Button>
      ) : null}
    </div>
  );
}
