'use client';

import type { JSX } from 'react';

import { EnginesView } from '@/app/(dashboard)/engines/engines-view';
import type { EngineWorkflowViewAnswer } from '@/app/(dashboard)/engines/workflow-actions';
import { WorkflowViewer } from '@/app/(dashboard)/engines/workflow-viewer';
import { ok } from '@/lib/action-result';
import type { EngineWorkflowGraph, EngineWorkflowLink, EngineWorkflowStep, EngineWorkflowSummary } from '@/lib/engines/port';
import { useLocale } from '@/lib/prefs';

/**
 * The workflow viewer open over the Engines page, on a fixture: an order
 * workflow with every shape the viewer draws — two ways in, a condition with
 * both answers, an error output, an AI step with its parts, a filter, two
 * branches meeting again, a loop and a switched-off step. Step names are the
 * builder's own, so the Arabic page gets Arabic names.
 */

type Names = Record<'hook' | 'cron' | 'find' | 'paid' | 'invoice' | 'alert' | 'summary' | 'model' | 'memory' | 'crm' | 'remind' | 'loop' | 'archive', string>;

const NAMES: Record<'en' | 'ar', Names> = {
  en: {
    hook: 'New order',
    cron: 'Every morning at 8',
    find: 'Find the customer',
    paid: 'Is it paid?',
    invoice: 'Send the invoice',
    alert: 'Tell the team',
    summary: 'Summarise the order',
    model: 'OpenAI Chat Model',
    memory: 'Simple Memory',
    crm: 'Save to the CRM',
    remind: 'Remind the customer',
    loop: 'Loop Over Items',
    archive: 'Archive the old sheet',
  },
  ar: {
    hook: 'طلب جديد',
    cron: 'كل صباح الساعة 8',
    find: 'ابحث عن العميل',
    paid: 'هل دُفع؟',
    invoice: 'أرسل الفاتورة',
    alert: 'أبلغ الفريق',
    summary: 'لخّص الطلب',
    model: 'OpenAI Chat Model',
    memory: 'Simple Memory',
    crm: 'احفظ في نظام العملاء',
    remind: 'ذكّر العميل',
    loop: 'Loop Over Items',
    archive: 'أرشف الجدول القديم',
  },
};

const TYPES: Record<keyof Names, string> = {
  hook: 'Webhook',
  cron: 'Schedule Trigger',
  find: 'Google Sheets',
  paid: 'If',
  invoice: 'Gmail',
  alert: 'Slack',
  summary: 'AI Agent',
  model: 'OpenAI Chat Model',
  memory: 'Simple Memory',
  crm: 'HubSpot',
  remind: 'WhatsApp',
  loop: 'Loop Over Items',
  archive: 'Google Drive',
};

const STARTS = new Set<keyof Names>(['hook', 'cron']);

function fixture(names: Names, empty: boolean): EngineWorkflowGraph {
  if (empty) return { steps: [], links: [], truncated: false };
  const ids = Object.keys(names) as (keyof Names)[];
  const steps: EngineWorkflowStep[] = ids.map((id) => ({
    id,
    name: names[id],
    type: TYPES[id],
    starts: STARTS.has(id),
    disabled: id === 'archive',
  }));
  const link = (from: keyof Names, to: keyof Names, extra: Partial<EngineWorkflowLink> = {}): EngineWorkflowLink => ({
    from,
    to,
    kind: 'next',
    way: null,
    condition: null,
    ...extra,
  });
  const links: EngineWorkflowLink[] = [
    link('hook', 'find'),
    link('cron', 'loop'),
    link('loop', 'archive', { way: { kind: 'done' } }),
    link('loop', 'find', { way: { kind: 'each' } }),
    link('find', 'paid'),
    link('paid', 'invoice', { way: { kind: 'yes' } }),
    link('paid', 'remind', { way: { kind: 'no' } }),
    link('invoice', 'summary', { way: { kind: 'ok' } }),
    link('invoice', 'alert', { way: { kind: 'error' }, condition: names === NAMES.ar ? 'المبلغ أكبر من 1000' : 'Total over 1,000' }),
    link('model', 'summary', { kind: 'part' }),
    link('memory', 'summary', { kind: 'part' }),
    link('summary', 'crm'),
    link('remind', 'crm'),
  ];
  return { steps, links, truncated: false };
}

const WORKFLOW: EngineWorkflowSummary = { id: 'Xy12', name: 'Orders → invoices', active: true, updatedAt: '2026-10-23T07:40:00.000Z' };

export function WorkflowPreview({ empty }: { empty: boolean }): JSX.Element {
  const locale = useLocale();
  const answer: EngineWorkflowViewAnswer = ok({ graph: fixture(NAMES[locale], empty), readAt: '2026-10-23T08:15:00.000Z' });
  return (
    <>
      <EnginesView />
      <WorkflowViewer workflow={WORKFLOW} engineName="n8n" answer={answer} busy={false} onReload={() => undefined} onClose={() => undefined} />
    </>
  );
}
