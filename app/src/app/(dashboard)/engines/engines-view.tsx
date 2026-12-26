'use client';

import { useState } from 'react';

import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { storedErrorMessage, type StoredEngineError } from '@/lib/engines/errors';
import { ENGINE_REGISTRY, isBuiltEngine, type BuiltEngineId } from '@/lib/engines/registry';
import { since } from '@/lib/format';
import { checkFreshness } from '@/lib/live/freshness';
import { nowInstant } from '@/lib/now';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { leavingFrom, leavingWords } from '@/lib/publishing/leaving-words';
import { useWork } from '@/lib/use-work';
import type { EngineView } from '@/lib/workspace/derive';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DegradedNotice } from '@/components/ui/DegradedNotice';
import { EngineMark } from '@/components/ui/EngineMark';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import { SoonBadge } from '@/components/ui/SoonBadge';

import { readConnectionLeaving, removeEngineConnection, syncEngineRuns, testEngineConnection } from './actions';
import { CONNECTABLE, ConnectEngineForm } from './connect-form';
import { EngineWorkflows } from './engine-workflows';
import { ReplaceKeyForm } from './replace-key-form';

const STATUS_TONE = { untested: 'muted', connected: 'ok', error: 'bad' } as const satisfies Record<EngineConnection['status'], Tone>;

/** Static class names per count — Tailwind only emits classes it can read in the source. */
const LOCKED_COLUMNS = ['', 'md:grid-cols-1', 'md:grid-cols-2', 'md:grid-cols-3'] as const;

type Connecting = { engine: BuiltEngineId; choosable: boolean };

/**
 * One container per engine, in registry order. A built engine lists its
 * connections and offers the real actions; an unbuilt one is shown locked with
 * no control at all (ADR-058) — the name and the reason stay in the
 * accessibility tree, which `inert` would have dropped.
 */
export function EnginesView() {
  const t = useT();
  const { view, connectionsUnread } = useWorkspace();
  // no offer over connections that were not read: the one asked for may be there already
  const mayConnect = can(useRole(), 'engines.manage') && !connectionsUnread;
  const [connecting, setConnecting] = useState<Connecting | null>(null);
  const built = view.engines.flatMap((e) => (isBuiltEngine(e.entry.id) ? [{ id: e.entry.id, engine: e }] : []));
  const locked = view.engines.filter((e) => !isBuiltEngine(e.entry.id));
  const first = CONNECTABLE[0];

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <PageHeader
          title={t('eng.title')}
          lede={t('eng.lede')}
          eyebrow={t('cap.builtOf', { built: built.length, total: view.engines.length })}
          actions={
            first && mayConnect ? (
              <Button variant="solid" icon="plus" onClick={() => setConnecting({ engine: first, choosable: true })}>
                {t('action.connectEngine')}
              </Button>
            ) : null
          }
        />
      </RevealItem>

      <DegradedNotice />

      {/* built engines take the full width — they hold real rows and real controls;
          the locked ones sit in one row below, at their natural height */}
      {built.map(({ id, engine }) => (
        <RevealItem key={id}>
          <EngineContainer engine={engine} onConnect={mayConnect ? () => setConnecting({ engine: id, choosable: false }) : null} />
        </RevealItem>
      ))}
      {locked.length > 0 ? (
        <RevealItem>
          <div className={cn('grid gap-4', LOCKED_COLUMNS[Math.min(locked.length, LOCKED_COLUMNS.length - 1)])}>
            {locked.map((e) => (
              <LockedEngine key={e.entry.id} engine={e} />
            ))}
          </div>
        </RevealItem>
      ) : null}

      {connecting ? (
        <ConnectEngineForm engine={connecting.engine} choosable={connecting.choosable} open onClose={() => setConnecting(null)} />
      ) : null}
    </RevealGroup>
  );
}

/** `onConnect` is null for a role that may not connect an engine — the offer is not made, rather than refused. */
function EngineContainer({ engine, onConnect }: { engine: EngineView; onConnect: (() => void) | null }) {
  const t = useT();
  const { connectionsUnread } = useWorkspace();
  const name = ENGINE_REGISTRY[engine.entry.id].name;
  const n = engine.connections.length;
  const none = t(connectionsUnread ? 'state.incomplete.title' : 'eng.noConnections');

  return (
    <Card className="h-full">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <EngineMark id={engine.entry.id} />
          <div className="min-w-0">
            <h2 className="text-card font-semibold text-ink-900">
              <bdi>{name}</bdi>
            </h2>
            <p className="mt-[2px] text-xs text-ink-600">{t(`eng.${engine.entry.id}.desc`)}</p>
          </div>
        </div>
        <StatusPill tone={engine.connectedCount > 0 ? 'ok' : engine.errorCount > 0 ? 'bad' : 'muted'} icon={false}>
          {n === 0 ? none : t('eng.connections', { n })}
        </StatusPill>
      </header>

      {n === 0 ? (
        <div className="mt-4 flex flex-col items-start gap-3 rounded-card border border-dashed border-ink-300 bg-white/40 p-4">
          <p className="text-body text-ink-600">{none}</p>
          {onConnect ? (
            <Button size="sm" variant="solid" icon="plus" onClick={onConnect}>
              {t('eng.form.title', { name })}
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className="mt-4 grid gap-3 lg:grid-cols-2">
          {engine.connections.map((c) => (
            <ConnectionRow key={c.id} connection={c} />
          ))}
          {onConnect ? (
            <li className="flex items-center">
              <Button size="sm" variant="ghost" icon="plus" onClick={onConnect}>
                {t('action.connectEngine')}
              </Button>
            </li>
          ) : null}
        </ul>
      )}
    </Card>
  );
}

function ConnectionRow({ connection }: { connection: EngineConnection }) {
  const t = useT();
  const locale = useLocale();
  const role = useRole();
  const { toast, retry, openOverlay } = useWorkspace();
  const [pending, start] = useWork();
  const [reading, startReading] = useWork();
  const [busy, setBusy] = useState<'test' | 'sync' | null>(null);
  const [replacingKey, setReplacingKey] = useState(false);
  const mayManage = can(role, 'engines.manage');
  const maySync = can(role, 'runs.sync');
  // every stored connection is of a built engine; the guard is for the type, and hides the control otherwise
  const builtEngine = isBuiltEngine(connection.engine) ? connection.engine : null;

  const run = (kind: 'test' | 'sync', fn: () => Promise<ActionResult>) => {
    setBusy(kind);
    start(async () => {
      const res = await fn();
      toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
      setBusy(null);
      retry();
    });
  };

  // the question says what goes with the connection, read as it is asked (W-170); unread, it still says that anything waiting is cancelled
  const confirmRemove = () =>
    startReading(async () => {
      const leaving = leavingWords(t, await leavingFrom(() => readConnectionLeaving(connection.id)));
      openOverlay({
        kind: 'confirm',
        title: t('eng.remove.title'),
        body: leaving ? `${t('eng.remove.body')} ${leaving}` : t('eng.remove.body'),
        confirmLabel: t('action.remove'),
        tone: 'danger',
        onConfirm: async () => {
          const res = await removeEngineConnection(connection.id);
          toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
          retry();
        },
      });
    });

  const host = (() => {
    try {
      return new URL(connection.baseUrl).host;
    } catch {
      return connection.baseUrl;
    }
  })();

  return (
    <li className="glass-tile flex flex-col gap-3 rounded-card p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p dir="auto" className="truncate text-body font-semibold text-ink-900 align-page">{connection.label}</p>
          <p className="ltr-num truncate font-mono text-mono-sm text-ink-600">{host}</p>
        </div>
        <StatusPill tone={STATUS_TONE[connection.status]}>{t(`eng.status.${connection.status}`)}</StatusPill>
      </div>

      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
        <LastChecked at={connection.lastTestedAt} />
        {connection.workflowCount !== null ? (
          <div className="flex items-center gap-1.5">
            <Icon name="branch" size={12} />
            <dd>{t('eng.workflows', { n: connection.workflowCount })}</dd>
          </div>
        ) : null}
      </dl>

      {connection.status === 'error' && connection.lastError ? (
        <LastError error={connection.lastError} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {mayManage ? (
          <Button size="sm" icon="refresh" disabled={pending} onClick={() => run('test', () => testEngineConnection(connection.id))}>
            {busy === 'test' ? t('action.working') : t('action.test')}
          </Button>
        ) : null}
        {maySync ? (
          <Button size="sm" icon="history" disabled={pending} onClick={() => run('sync', () => syncEngineRuns(connection.id))}>
            {busy === 'sync' ? t('action.syncing') : t('action.sync')}
          </Button>
        ) : null}
        <a
          href={connection.baseUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900"
        >
          <Icon name="external" size={13} />
          {t('action.openEngine', { name: ENGINE_REGISTRY[connection.engine].name })}
        </a>
        {mayManage && builtEngine ? (
          <Button size="sm" variant="ghost" icon="key" disabled={pending} onClick={() => setReplacingKey(true)}>
            {t('eng.key.replace')}
          </Button>
        ) : null}
        {mayManage ? (
          <Button size="sm" variant="ghost" icon="trash" className="ms-auto text-critical-ink hover:text-critical-ink" disabled={pending} aria-busy={reading} onClick={() => (reading ? undefined : confirmRemove())}>
            {reading ? t('action.working') : t('action.remove')}
          </Button>
        ) : null}
      </div>

      <EngineWorkflows connection={connection} />

      {replacingKey && builtEngine ? (
        <ReplaceKeyForm connection={connection} engine={builtEngine} host={host} onClose={() => setReplacingKey(false)} />
      ) : null}
    </li>
  );
}

/**
 * When the connection was last checked (W-40). The health check records a
 * check at least once a quarter hour, so half an hour without one means the
 * checks themselves stopped, and the card says so instead of looking current.
 */
function LastChecked({ at }: { at: string | null }) {
  const t = useT();
  const locale = useLocale();
  const late = checkFreshness(at, nowInstant().getTime()) === 'late';
  return (
    <div className={cn('flex items-center gap-1.5', late && 'text-warning-ink')}>
      <Icon name={late ? 'alert' : 'clock'} size={12} />
      <dd>
        {at ? t('eng.lastChecked', { when: since(at, locale) }) : t('eng.notChecked')}
        {late ? ` · ${t('eng.checksLate')}` : null}
      </dd>
    </div>
  );
}

/** The last test's failure, in the reader's language — the same words its toast used (`BUG-11`). */
function LastError({ error }: { error: StoredEngineError }) {
  const t = useT();
  const { key, params } = storedErrorMessage(error);
  return (
    <p role="status" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
      {t(key, params)}
    </p>
  );
}

function LockedEngine({ engine }: { engine: EngineView }) {
  const t = useT();
  const name = ENGINE_REGISTRY[engine.entry.id].name;
  return (
    <div
      role="group"
      aria-disabled="true"
      aria-label={`${name} — ${t('cap.soon')}`}
      className="surface-card flex h-full flex-col rounded-card p-5 shadow-hair"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <EngineMark id={engine.entry.id} muted />
          <div className="min-w-0">
            <h2 className="text-card font-semibold text-ink-700">
              <bdi>{name}</bdi>
            </h2>
            <p className="mt-[2px] text-xs text-ink-600">{t(`eng.${engine.entry.id}.desc`)}</p>
          </div>
        </div>
        <SoonBadge id={engine.entry.id} />
      </header>
      <div className="mt-4 flex items-start gap-3 rounded-card border border-dashed border-ink-300 bg-white/40 p-4">
        <Icon name="lock" size={15} className="mt-[2px] shrink-0 text-ink-400" />
        <div>
          <p className="text-body font-semibold text-ink-700">{t('cap.soonTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-600">{t('eng.soonNote')}</p>
        </div>
      </div>
    </div>
  );
}

