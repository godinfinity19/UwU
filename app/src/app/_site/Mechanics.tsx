'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  getSiteContent,
  type WorkflowStage,
  type WorkflowStageKey,
} from './content';
import { cn } from '@/lib/cn';
import { DUR, EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { emitMascotEvent } from '@/components/uwu/useMascot';

const CYCLE = 4200;

/**
 * Pure flat geometric & architectural SVG glyphs — zero container, zero background box.
 */
const WORKFLOW_GLYPHS: Record<WorkflowStageKey, ReactNode> = {
  brainstorm: (
    <>
      <polygon
        points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeOpacity="0.9"
      />
      <line x1="12" y1="2.2" x2="12" y2="7.2" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <line x1="20.5" y1="7.1" x2="16.2" y2="9.6" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <line x1="20.5" y1="16.9" x2="16.2" y2="14.4" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <line x1="12" y1="21.8" x2="12" y2="16.8" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <line x1="3.5" y1="16.9" x2="7.8" y2="14.4" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <line x1="3.5" y1="7.1" x2="7.8" y2="9.6" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.6" />
      <path
        d="M12 6.2C12.8 9.8 14.2 11.2 17.8 12C14.2 12.8 12.8 14.2 12 17.8C11.2 14.2 9.8 12.8 6.2 12C9.8 11.2 11.2 9.8 12 6.2Z"
        fill="currentColor"
      />
    </>
  ),
  workflow: (
    <>
      <path
        d="M6.2 12 C9 12, 9.2 6.2, 12 6.2 C14.8 6.2, 15 12, 17.8 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M6.2 12 C9 12, 9.2 17.8, 12 17.8 C14.8 17.8, 15 12, 17.8 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
      <line x1="6.2" y1="12" x2="17.8" y2="12" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" strokeOpacity="0.65" />
      <polygon points="4.5,9.4 7.1,12 4.5,14.6 1.9,12" fill="currentColor" />
      <polygon points="12,3.6 14.6,6.2 12,8.8 9.4,6.2" fill="currentColor" />
      <polygon points="12,15.2 14.6,17.8 12,20.4 9.4,17.8" fill="currentColor" />
      <circle cx="19.5" cy="12" r="2.6" fill="currentColor" />
    </>
  ),
  cognition: (
    <>
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.2" strokeOpacity="0.75" />
      <polygon
        points="12,4.4 18.6,8.2 18.6,15.8 12,19.6 5.4,15.8 5.4,8.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <line x1="12" y1="4.4" x2="12" y2="19.6" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.5" />
      <line x1="5.4" y1="8.2" x2="18.6" y2="15.8" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.5" />
      <line x1="18.6" y1="8.2" x2="5.4" y2="15.8" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.5" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
      <circle cx="12" cy="4.4" r="1.4" fill="currentColor" />
      <circle cx="18.6" cy="8.2" r="1.4" fill="currentColor" />
      <circle cx="18.6" cy="15.8" r="1.4" fill="currentColor" />
      <circle cx="12" cy="19.6" r="1.4" fill="currentColor" />
      <circle cx="5.4" cy="15.8" r="1.4" fill="currentColor" />
      <circle cx="5.4" cy="8.2" r="1.4" fill="currentColor" />
    </>
  ),
  mesh: (
    <>
      <polygon
        points="12,2.4 20.4,7.2 20.4,16.8 12,21.6 3.6,16.8 3.6,7.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <polygon
        points="12,7.2 16.2,9.6 16.2,14.4 12,16.8 7.8,14.4 7.8,9.6"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <polyline points="3.6,7.2 12,12 20.4,7.2" fill="none" stroke="currentColor" strokeWidth="1.45" />
      <line x1="12" y1="12" x2="12" y2="21.6" stroke="currentColor" strokeWidth="1.45" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  autonomous: (
    <>
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.65" />
      <ellipse
        cx="12"
        cy="12"
        rx="9.2"
        ry="4.1"
        transform="rotate(32 12 12)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeOpacity="0.8"
      />
      <ellipse
        cx="12"
        cy="12"
        rx="9.2"
        ry="4.1"
        transform="rotate(-32 12 12)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeOpacity="0.8"
      />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" />
    </>
  ),
};

function WorkflowFlatGlyph({
  stageKey,
  size = 22,
  color,
  className,
}: {
  stageKey: WorkflowStageKey;
  size?: number;
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      className={cn('shrink-0 select-none overflow-visible', className)}
      style={color ? { color } : undefined}
    >
      {WORKFLOW_GLYPHS[stageKey]}
    </svg>
  );
}

const STAGE_SPEC_EN: Record<
  WorkflowStageKey,
  { short: string; input: string; broker: string; output: string; latency: string; trace: string }
> = {
  brainstorm: {
    short: 'Intent Parser',
    input: 'Raw Prompt / Webhook',
    broker: 'Semantic AST Compiler',
    output: 'Executable Blueprint',
    latency: '14ms parse',
    trace: '{ "intent": "multi_cut_9x16", "branches": 5, "guard": "strict" }',
  },
  workflow: {
    short: 'Workflow DAG',
    input: 'Blueprint Graph',
    broker: 'Multi-Engine Router',
    output: 'n8n · Zapier · Albato',
    latency: '0-hop fanout',
    trace: '{ "route": ["n8n.dag.main", "zapier.crm.hook", "albato.sync"] }',
  },
  cognition: {
    short: 'AI Cognition',
    input: 'Context + Media Stream',
    broker: 'Multi-Agent Guardrail',
    output: 'Scored & Verified Payload',
    latency: '99.4% precision',
    trace: '{ "agent": "uwu_cortex_v2", "virality_score": 94.8, "policy": "PASS" }',
  },
  mesh: {
    short: 'Cloud Mesh',
    input: 'Signed Payload',
    broker: 'OAuth2 + R2/S3 Vault',
    output: 'Multi-Cloud Sync',
    latency: 'TLS 1.3 mTLS',
    trace: '{ "vault": "AES-256-GCM", "storage": "r2://uwumat9-prod/cuts" }',
  },
  autonomous: {
    short: 'Self-Healing',
    input: 'Live Execution Trace',
    broker: 'Auto-Retry & Circuit Guard',
    output: 'Guaranteed Delivery',
    latency: '99.98% SLA',
    trace: '{ "status": "DISPATCHED", "retries": 0, "networks": 5 }',
  },
};

const STAGE_SPEC_AR: Record<
  WorkflowStageKey,
  { short: string; input: string; broker: string; output: string; latency: string; trace: string }
> = {
  brainstorm: {
    short: 'تحليل النية',
    input: 'أمر خام / Webhook',
    broker: 'مُحلّل دلالي ذكي',
    output: 'مخطط تنفيذي مهيكل',
    latency: '14ms استجابة',
    trace: '{ "intent": "multi_cut_9x16", "branches": 5, "guard": "strict" }',
  },
  workflow: {
    short: 'مسارات DAG',
    input: 'مخطط المهام',
    broker: 'موجّه المحركات المتعددة',
    output: 'n8n · Zapier · Albato',
    latency: 'توازي فوري',
    trace: '{ "route": ["n8n.dag.main", "zapier.crm.hook", "albato.sync"] }',
  },
  cognition: {
    short: 'إدراك بشري',
    input: 'سياق وبيانات حية',
    broker: 'حوكمة الوكلاء الأذكياء',
    output: 'مخرجات مُدقّقة ومُقيّمة',
    latency: '99.4% دقة',
    trace: '{ "agent": "uwu_cortex_v2", "virality_score": 94.8, "policy": "PASS" }',
  },
  mesh: {
    short: 'شبكة السحابة',
    input: 'حزمة مشفّرة',
    broker: 'خزنة OAuth2 و R2/S3',
    output: 'مزامنة سحابية شاملة',
    latency: 'TLS 1.3 مشفر',
    trace: '{ "vault": "AES-256-GCM", "storage": "r2://uwumat9-prod/cuts" }',
  },
  autonomous: {
    short: 'تعافٍ ذاتي',
    input: 'تتبّع التنفيذ الحي',
    broker: 'معالجة الأخطاء التلقائية',
    output: 'تسليم مضمون 100%',
    latency: '99.98% SLA',
    trace: '{ "status": "DISPATCHED", "retries": 0, "networks": 5 }',
  },
};

export function Mechanics() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { MECHANICS, WORKFLOW_STAGES: stages } = getSiteContent(locale);
  const [index, setIndex] = useState(0);
  const [activeNodeInspect, setActiveNodeInspect] = useState<'input' | 'broker' | 'output'>('broker');
  const [isSimulatingAll, setIsSimulatingAll] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isSimulatingAll) return;
    const id = window.setInterval(() => {
      const el = root.current;
      if (!el) return;
      if (document.visibilityState === 'hidden') return;
      if (el.matches(':hover')) return;
      if (el.contains(document.activeElement)) return;
      setIndex((prev) => (prev + 1) % stages.length);
    }, CYCLE);
    return () => window.clearInterval(id);
  }, [stages.length, isSimulatingAll]);

  const handleRunFullSimulation = () => {
    setIsSimulatingAll(true);
    setIndex(0);
    stages.forEach((_, idx) => {
      if (idx === 0) return;
      window.setTimeout(() => setIndex(idx), idx * 520);
    });
    window.setTimeout(() => {
      setIsSimulatingAll(false);
      emitMascotEvent({
        state: 'success',
        title: isAr ? 'اكتملت محاكاة المراحل الخمس بنجاح' : '5-Stage DAG Simulation Complete',
        message: isAr
          ? 'تم التحقق من تحليل النية وتوجيه n8n وحوكمة الذكاء الاصطناعي والتشفير السحابي'
          : 'Intent AST, multi-engine DAG, AI guardrails, and cloud vault verified end to end',
        durationMs: 4000,
      });
    }, stages.length * 520);
  };

  const active: WorkflowStage | undefined = stages[index] ?? stages[0];
  if (!active) return null;

  const specs = isAr ? STAGE_SPEC_AR : STAGE_SPEC_EN;
  const activeSpec = specs[active.key];

  return (
    <div ref={root} className="mx-auto mt-6 w-full max-w-[1080px]">
      {/* Top 5-Stage Architectural Command Ribbon — Flat Containerless Icons */}
      <div
        role="tablist"
        aria-label={MECHANICS.eyebrow}
        className="grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {stages.map((s, i) => {
          const on = i === index;
          const spec = specs[s.key];
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setIndex(i)}
              className={cn(
                'group relative flex cursor-pointer flex-col justify-between gap-3 overflow-hidden rounded-card border px-4 py-3.5 text-start transition-all duration-240 ease-brand',
                on
                  ? 'border-ink-900 bg-ink-900 text-white shadow-lift'
                  : 'border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50',
              )}
            >
              {/* Top laser line */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-[2px] transition-opacity duration-240"
                style={{
                  backgroundColor: s.color,
                  opacity: on ? 1 : 0,
                }}
              />

              <div className="flex w-full items-center justify-between gap-2">
                {/* Flat Containerless Geometric Icon */}
                <WorkflowFlatGlyph
                  stageKey={s.key}
                  size={24}
                  color={on ? s.color : undefined}
                  className={cn(
                    'transition-transform duration-240 ease-brand group-hover:scale-110',
                    !on && 'text-ink-500 group-hover:text-ink-900',
                  )}
                />
                <span
                  className={cn(
                    'font-mono text-mono-xs font-semibold tracking-wider',
                    on ? 'text-white/65' : 'text-ink-400',
                  )}
                >
                  0{i + 1}
                </span>
              </div>

              <div>
                <p
                  className={cn(
                    'truncate text-xs font-bold tracking-tight sm:text-card',
                    on ? 'text-white' : 'text-ink-900',
                  )}
                >
                  {spec.short}
                </p>
                <p
                  className={cn(
                    'mt-0.5 truncate font-mono text-mono-xs',
                    on ? 'text-white/60' : 'text-ink-400',
                  )}
                >
                  {s.tag}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Architectural Stage Deck */}
      <div className="mt-3 grid gap-3 lg:grid-cols-12">
        {/* Left 6 Cols: Active Stage Deep Telemetry Console */}
        <div
          className="on-ink relative flex flex-col justify-between overflow-hidden rounded-canvas border border-ink-900 bg-ink-900 p-6 text-white shadow-lift lg:col-span-6"
          style={{
            backgroundImage: `radial-gradient(90% 80% at 15% 10%, ${active.color}24 0%, transparent 65%), linear-gradient(160deg, #0E0D10 0%, #151419 100%)`,
          }}
        >
          <span aria-hidden className="hatch-lt pointer-events-none absolute inset-0 opacity-[0.06]" />

          <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
            <div className="flex items-center gap-2.5">
              <WorkflowFlatGlyph stageKey={active.key} size={20} color={active.color} />
              <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-white/75">
                {MECHANICS.cardKicker}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRunFullSimulation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-white transition-colors hover:border-brand-500 hover:bg-brand-500"
              >
                <Icon name="bolt" size={11} className="text-brand-lift" />
                <span>
                  {isSimulatingAll
                    ? isAr
                      ? 'جاري التنفيذ المتسلسل...'
                      : 'Running 01→05...'
                    : isAr
                      ? 'محاكاة المراحل الـ 5'
                      : 'Simulate All 5 Stages'}
                </span>
              </button>
              <span
                className="rounded-full px-2.5 py-0.5 font-mono text-mono-xs font-semibold"
                style={{
                  backgroundColor: `${active.color}22`,
                  color: active.color,
                  border: `1px solid ${active.color}55`,
                }}
              >
                {active.tag}
              </span>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.key}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{ duration: DUR.fast, ease: EASE }}
              className="relative my-5"
            >
              <div className="flex items-center gap-3.5">
                {/* Large Flat Containerless Icon */}
                <WorkflowFlatGlyph stageKey={active.key} size={38} color={active.color} />
                <h3 className="text-sub font-bold leading-snug tracking-tight text-white">
                  {active.label}
                </h3>
              </div>

              <p className="mt-3 text-body leading-relaxed text-white/80">
                {active.copy}
              </p>

              {/* Interactive 3-Node Pipeline Strip */}
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-4">
                {(
                  [
                    { id: 'input', labelEn: 'INPUT', labelAr: 'المدخلات', val: activeSpec.input },
                    { id: 'broker', labelEn: 'BROKER CORE', labelAr: 'نواة سمسار', val: activeSpec.broker },
                    { id: 'output', labelEn: 'OUTPUT', labelAr: 'المخرجات', val: activeSpec.output },
                  ] as const
                ).map((node) => {
                  const selected = activeNodeInspect === node.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setActiveNodeInspect(node.id)}
                      className={cn(
                        'cursor-pointer rounded-in border p-2 text-start transition-colors',
                        selected
                          ? 'border-white/25 bg-white/10'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/20',
                      )}
                    >
                      <p className="font-mono text-mono-xs uppercase text-white/50">
                        {isAr ? node.labelAr : node.labelEn}
                      </p>
                      <p
                        className="mt-1 truncate text-xs font-semibold"
                        style={{ color: selected ? active.color : '#FFFFFF' }}
                      >
                        {node.val}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Live JSON Trace Bar */}
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-in border border-white/10 bg-ink-900/80 px-3 py-2 font-mono text-mono-xs text-white/80">
                <span className="truncate">{activeSpec.trace}</span>
                <span
                  className="shrink-0 font-semibold"
                  style={{ color: active.color }}
                >
                  [{activeNodeInspect.toUpperCase()}]
                </span>
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="relative flex items-center justify-between gap-3 border-t border-white/10 pt-3.5 font-mono text-mono-xs text-white/65">
            <span className="flex items-center gap-2">
              <Icon name="sparkles" size={13} className="text-brand-lift" />
              {MECHANICS.cardFoot}
            </span>
            <span className="ltr-num text-white/90">{activeSpec.latency}</span>
          </div>
        </div>

        {/* Right 6 Cols: Interactive Vector Circuit Blueprint */}
        <div className="relative flex flex-col justify-between overflow-hidden rounded-canvas border border-ink-200 bg-white p-6 shadow-card lg:col-span-6">
          <span aria-hidden className="pat-grid pointer-events-none absolute inset-0 opacity-60" />

          <div className="relative flex items-center justify-between gap-2">
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-wider text-ink-500">
              {isAr ? 'مخطط تدفق البيانات المعماري (تفاعلي)' : 'INTERACTIVE CIRCUIT TOPOLOGY · CLICK ANY NODE'}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-mono-xs font-semibold text-success-ink">
              <span className="h-1.5 w-1.5 rounded-full bg-success-lift" />
              {isAr ? 'متزامن لحظيًا' : 'LIVE BUS'}
            </span>
          </div>

          {/* Interactive SVG Vector Circuit */}
          <div className="relative my-4 flex flex-col gap-2.5">
            {stages.map((s, i) => {
              const on = i === index;
              const spec = specs[s.key];
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setIndex(i)}
                  className={cn(
                    'group relative flex cursor-pointer items-center gap-3.5 rounded-in border px-3.5 py-2.5 text-start transition-all duration-200 ease-brand',
                    on
                      ? 'border-ink-900 bg-ink-50/90 shadow-hair'
                      : 'border-ink-150 bg-white/85 hover:border-ink-300',
                  )}
                >
                  {/* Active side indicator */}
                  <span
                    aria-hidden
                    className="h-5 w-[3px] shrink-0 rounded-full transition-colors"
                    style={{ backgroundColor: on ? s.color : '#DCDAD5' }}
                  />

                  {/* Flat Containerless Glyph */}
                  <WorkflowFlatGlyph
                    stageKey={s.key}
                    size={22}
                    color={on ? s.color : '#5B5963'}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'truncate text-xs font-bold tracking-tight sm:text-card',
                          on ? 'text-ink-900' : 'text-ink-700',
                        )}
                      >
                        {s.label}
                      </span>
                      <span
                        className="ltr-num shrink-0 font-mono text-mono-xs font-semibold"
                        style={{ color: on ? s.color : '#8D8B95' }}
                      >
                        {spec.latency}
                      </span>
                    </div>

                    {/* Animated Progress Conduit Bar */}
                    <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-ink-150">
                      <motion.span
                        aria-hidden
                        className="block h-full rounded-full"
                        style={{ backgroundColor: s.color }}
                        initial={false}
                        animate={{ width: on ? '100%' : '22%', opacity: on ? 1 : 0.45 }}
                        transition={{ duration: reduce ? 0 : 0.55, ease: EASE }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center justify-between border-t border-ink-150 pt-3 font-mono text-mono-xs text-ink-500">
            <span>{isAr ? 'بروتوكول التوجيه: Samsar Mesh v2.4' : 'PROTOCOL: SAMSAR MESH v2.4'}</span>
            <span className="ltr-num font-semibold text-ink-900">
              STAGE 0{index + 1} / 05 ACTIVE
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
