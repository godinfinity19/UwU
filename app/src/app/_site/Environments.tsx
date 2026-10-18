'use client';
/* eslint-disable @next/next/no-img-element */

import { motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon, Logomark } from '@/components/ui/Icon';
import { emitMascotEvent } from '@/components/uwu/useMascot';

type IntegrationKey = 'n8n' | 'zapier' | 'albato' | 'make' | 'cloud' | 'webhooks';

interface WorkflowIntegrationNode {
  key: IntegrationKey;
  name: string;
  roleEn: string;
  roleAr: string;
  protocol: string;
  endpoint: string;
  latency: string;
  color: string;
  state: 'live' | 'ready';
  specsEn: string[];
  specsAr: string[];
}

const INTEGRATIONS: WorkflowIntegrationNode[] = [
  {
    key: 'n8n',
    name: 'n8n Workflow DAG',
    roleEn: 'Primary Node-Graph Execution Engine',
    roleAr: 'محرك تنفيذ مسارات DAG الأساسي',
    protocol: 'WEBHOOK · gRPC · JSON',
    endpoint: 'POST /v2/broker/n8n/dag-execute → 200 OK',
    latency: '14ms',
    color: '#FF6D5A',
    state: 'live',
    specsEn: ['Parallel sub-workflows', 'Custom JS/Python nodes', 'Self-hosted & Cloud'],
    specsAr: ['مسارات فرعية متوازية', 'عُقد برمجية مخصصة', 'سحابي أو استضافة خاصة'],
  },
  {
    key: 'zapier',
    name: 'Zapier Automation',
    roleEn: '6,000+ SaaS App Trigger & Action Bridge',
    roleAr: 'جسر الربط مع +6,000 تطبيق ومنصة',
    protocol: 'REST HOOKS · OAUTH2',
    endpoint: 'POST /v2/broker/zapier/catch-hook → 200 OK',
    latency: '21ms',
    color: '#FF4F00',
    state: 'live',
    specsEn: ['Multi-step Zaps', 'Instant CRM & Slack triggers', 'Zero-code payload relay'],
    specsAr: ['مهام متعددة الخطوات', 'تنبيهات فورية للفرق', 'تمرير تلقائي للبيانات'],
  },
  {
    key: 'albato',
    name: 'Albato iPaaS',
    roleEn: 'Enterprise API & Data Transformation Bus',
    roleAr: 'منصة تكامل وتحويل البيانات المؤسسية',
    protocol: 'GRAPHQL · REST · MAPPING',
    endpoint: 'POST /v2/broker/albato/scenario-sync → 200 OK',
    latency: '18ms',
    color: '#38BDF8',
    state: 'live',
    specsEn: ['Bi-directional schema sync', 'Custom webhook builders', 'Rate-limit queuing'],
    specsAr: ['مزامنة ثنائية الاتجاه', 'بناء Webhooks مخصصة', 'جدولة ذكية للطلبات'],
  },
  {
    key: 'make',
    name: 'Make Scenarios',
    roleEn: 'Visual Router, Iterator & Array Aggregator',
    roleAr: 'موجّه السيناريوهات المرئية وتجميع البيانات',
    protocol: 'HTTP STREAM · JSON',
    endpoint: 'POST /v2/broker/make/router-fanout → 200 OK',
    latency: '19ms',
    color: '#A855F7',
    state: 'live',
    specsEn: ['Conditional branching', 'Error handler routes', 'Real-time webhook response'],
    specsAr: ['تفرع شرطي ذكي', 'مسارات معالجة الأخطاء', 'استجابة لحظية فورية'],
  },
  {
    key: 'cloud',
    name: 'AWS S3 & Cloudflare R2',
    roleEn: 'Zero-Egress Media & Artifact Object Vault',
    roleAr: 'خزنة الوسائط والملفات السحابية المشفرة',
    protocol: 'S3 API · SIGNED URLS',
    endpoint: 'PUT s3://uwumat9-vault/renders/master.mp4 → 200 OK',
    latency: '9ms',
    color: '#2DD4BF',
    state: 'live',
    specsEn: ['Presigned multipart streams', 'Edge CDN distribution', 'AES-256 encryption'],
    specsAr: ['رفع متوازي فائق السرعة', 'توزيع عبر شبكة الحافة', 'تشفير سحابي كامل'],
  },
  {
    key: 'webhooks',
    name: 'Universal Webhooks & API',
    roleEn: 'Direct Custom Backend & LLM Tool Calling',
    roleAr: 'ربط مباشر مع أي نظام خاص أو وكيل ذكي',
    protocol: 'HMAC-SHA256 · mTLS',
    endpoint: 'POST /v2/broker/events/dispatch [HMAC-SHA256] → 200 OK',
    latency: '11ms',
    color: '#F59E0B',
    state: 'live',
    specsEn: ['Signed event payloads', 'Idempotent retry keys', 'Sub-25ms dispatch'],
    specsAr: ['توقيع رقمي مشفر', 'منع تكرار العمليات', 'إرسال في أقل من 25ms'],
  },
];

/**
 * Pure Flat Containerless Vector Glyphs for each Automation Engine.
 * Zero wrapper box, zero background circle — floats directly in 3D space.
 */
const ENGINE_FLAT_GLYPHS: Record<IntegrationKey, ReactNode> = {
  n8n: (
    <>
      <circle cx="5" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="7" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="17" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="19" cy="12" r="2.6" fill="currentColor" />
      <path d="M7.4 10.8L9.6 8.2M7.4 13.2L9.6 15.8M14.4 8.2L16.6 10.8M14.4 15.8L16.6 13.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  zapier: (
    <>
      <line x1="12" y1="2.5" x2="12" y2="21.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <line x1="2.5" y1="12" x2="21.5" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <line x1="5.3" y1="5.3" x2="18.7" y2="18.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <line x1="18.7" y1="5.3" x2="5.3" y2="18.7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.8" fill="#0E0D10" stroke="currentColor" strokeWidth="1.8" />
    </>
  ),
  albato: (
    <>
      <polygon points="12,2.5 21,7.5 12,12.5 3,7.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <polyline points="3,12 12,17 21,12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points="3,16.5 12,21.5 21,16.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  make: (
    <>
      <rect x="3" y="6" width="5" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <rect x="9.5" y="4" width="5" height="16" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <rect x="16" y="7.5" width="5" height="9" rx="1.5" fill="currentColor" />
    </>
  ),
  cloud: (
    <>
      <polygon points="12,2.4 20.4,7.2 20.4,16.8 12,21.6 3.6,16.8 3.6,7.2" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <polyline points="3.6,7.2 12,12 20.4,7.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <line x1="12" y1="12" x2="12" y2="21.6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
    </>
  ),
  webhooks: (
    <>
      <circle cx="12" cy="6.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="6.5" cy="16.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="17.5" cy="16.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 8.9V12.5M12 12.5L8.2 14.8M12 12.5L15.8 14.8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="12.5" r="2" fill="currentColor" />
    </>
  ),
};

function EngineFlatGlyph({
  engine,
  size = 26,
  color,
}: {
  engine: IntegrationKey;
  size?: number;
  color: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      className="shrink-0 select-none overflow-visible"
      style={{
        color,
        filter: `drop-shadow(0 4px 12px ${color}55)`,
      }}
    >
      {ENGINE_FLAT_GLYPHS[engine]}
    </svg>
  );
}

export function Environments() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const reduce = useReduce();
  const [hovered, setHovered] = useState<IntegrationKey>('n8n');
  const [broadcastAll, setBroadcastAll] = useState(false);
  const [pingedKey, setPingedKey] = useState<IntegrationKey | null>(null);

  const activeNode = INTEGRATIONS.find((n) => n.key === hovered) ?? INTEGRATIONS[0]!;

  const handlePingNode = (node: WorkflowIntegrationNode) => {
    setHovered(node.key);
    setPingedKey(node.key);
    window.setTimeout(() => setPingedKey(null), 1200);
    emitMascotEvent({
      state: 'connect_accounts',
      title: isAr ? `تم التحقق من عقدة ${node.name}` : `${node.name} Node Verified`,
      message: `${node.endpoint} (${node.latency})`,
      durationMs: 3400,
    });
  };

  const handleBroadcastAll = () => {
    setBroadcastAll(true);
    window.setTimeout(() => setBroadcastAll(false), 1800);
    emitMascotEvent({
      state: 'working',
      title: isAr ? 'بث متزامن عبر المحركات الستة' : '6-Engine Mesh Broadcast Active',
      message: isAr
        ? 'تم إرسال نبضة الاختبار المتوازية إلى n8n و Zapier و Albato و Make و S3/R2'
        : 'Simultaneous workflow fanout across n8n, Zapier, Albato, Make, R2 & Webhooks',
      durationMs: 3800,
    });
  };

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      {/* 3D Isometric Workflow Integration Stage */}
      <div
        className="on-ink relative overflow-hidden rounded-canvas border border-ink-900 bg-ink-900 p-5 text-white shadow-lift sm:p-8"
        style={{
          backgroundColor: '#0B0A0E',
          backgroundImage:
            'radial-gradient(85% 65% at 50% 0%, rgba(224,79,38,0.18) 0%, rgba(56,189,248,0.08) 45%, rgba(11,10,14,0.98) 100%)',
        }}
      >
        {/* 3D Architectural Workflow Render Backdrop */}
        <img
          src="/site/workflow-dag.jpg"
          alt=""
          aria-hidden
          loading="lazy"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-screen"
        />

        {/* 3D Isometric Perspective Grid Floor */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[75%] opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            transform: 'perspective(900px) rotateX(58deg) translateY(18%) scale(1.25)',
            transformOrigin: 'center bottom',
          }}
        />

        {/* Top Telemetry Bar */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <EngineFlatGlyph engine={activeNode.key} size={22} color={activeNode.color} />
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-white/80">
              {isAr
                ? 'مصفوفة تكامل الورك فلو ثلاثية الأبعاد · اضغط على أي محرك للاختبار'
                : '3D WORKFLOW INTEGRATION MESH · CLICK ANY ENGINE TO SIMULATE'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBroadcastAll}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-brand-500/50 bg-brand-500/20 px-3 py-1 font-mono text-mono-xs font-semibold text-white transition-colors hover:bg-brand-500"
            >
              <Icon name="bolt" size={11} className="text-brand-lift" />
              <span>
                {broadcastAll
                  ? isAr
                    ? 'جاري البث لـ 6 محركات...'
                    : 'Broadcasting 6 Engines...'
                  : isAr
                    ? 'بث متزامن للمحركات الـ 6'
                    : 'Broadcast All 6 Engines'}
              </span>
            </button>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 font-mono text-mono-xs font-semibold text-white/90">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: activeNode.color }}
              />
              {activeNode.name} · {activeNode.latency}
            </span>
          </div>
        </div>

        {/* Central 3D Hub & Optical Conduit SVG Bridge */}
        <div className="relative z-10 my-6 flex flex-col items-center">
          {/* Central 3D Floating Samsar Broker Core — Clickable */}
          <motion.button
            type="button"
            onClick={handleBroadcastAll}
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            animate={reduce ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 4.6, ease: EASE, repeat: Infinity }}
            className="relative z-20 flex cursor-pointer items-center gap-3.5 rounded-2xl border border-white/20 px-5 py-3 text-start shadow-lift"
            style={{
              background:
                'linear-gradient(145deg, rgba(30,28,36,0.95) 0%, rgba(14,13,18,0.98) 100%)',
              boxShadow: `0 20px 44px -12px ${activeNode.color}55, 0 4px 0 0 rgba(255,255,255,0.12), inset 0 1px 1px rgba(255,255,255,0.3)`,
              transform: 'perspective(900px) rotateX(12deg)',
            }}
          >
            <Logomark size={26} />
            <div>
              <p className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-brand-lift">
                {isAr ? 'نواة التوجيه المركزية · اضغط للبث الشامل' : 'SAMSAR 3D BROKER CORE · CLICK TO FANOUT'}
              </p>
              <p className="text-sm font-bold tracking-tight text-white">
                {isAr
                  ? 'توزيع فوري وتكامل لا محدود مع أدوات الأتمتة'
                  : 'Universal Bi-Directional Workflow Orchestrator'}
              </p>
            </div>
          </motion.button>

          {/* 3D Laser Routing Conduits SVG */}
          <svg
            viewBox="0 0 960 76"
            className="pointer-events-none hidden h-[76px] w-full max-w-[960px] overflow-visible lg:block"
            aria-hidden
          >
            {[
              { key: 'n8n', x: 80, color: '#FF6D5A' },
              { key: 'zapier', x: 240, color: '#FF4F00' },
              { key: 'albato', x: 400, color: '#38BDF8' },
              { key: 'make', x: 560, color: '#A855F7' },
              { key: 'cloud', x: 720, color: '#2DD4BF' },
              { key: 'webhooks', x: 880, color: '#F59E0B' },
            ].map((branch) => {
              const on = broadcastAll || hovered === branch.key;
              const d = `M480,0 C480,38 ${branch.x},32 ${branch.x},74`;
              return (
                <g key={branch.key}>
                  <path
                    d={d}
                    fill="none"
                    stroke={on ? branch.color : 'rgba(255,255,255,0.16)'}
                    strokeWidth={on ? 2.8 : 1.2}
                    strokeDasharray={on ? undefined : '4 4'}
                  />
                  <circle
                    cx={branch.x}
                    cy={74}
                    r={on ? 4.8 : 2.8}
                    fill={on ? branch.color : 'rgba(255,255,255,0.35)'}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* 6 Isometric 3D Workflow Integration Decks */}
        <div
          className="relative z-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          style={{ perspective: '1200px' }}
        >
          {INTEGRATIONS.map((node, i) => {
            const on = broadcastAll || hovered === node.key;
            const isPinged = pingedKey === node.key;
            const specs = isAr ? node.specsAr : node.specsEn;
            const tiltY = i % 3 === 0 ? 4 : i % 3 === 2 ? -4 : 0;

            return (
              <motion.article
                key={node.key}
                onMouseEnter={() => setHovered(node.key)}
                onClick={() => handlePingNode(node)}
                animate={
                  reduce
                    ? undefined
                    : {
                        y: on ? -6 : [0, -3, 0],
                      }
                }
                transition={{
                  duration: on ? 0.28 : 5.2 + i * 0.45,
                  ease: EASE,
                  repeat: on ? 0 : Infinity,
                }}
                style={{
                  transform: `rotateX(7deg) rotateY(${tiltY}deg)`,
                  transformStyle: 'preserve-3d',
                  background: on
                    ? `linear-gradient(155deg, rgba(32,30,39,0.96) 0%, rgba(16,15,20,0.98) 100%)`
                    : 'linear-gradient(155deg, rgba(24,23,30,0.88) 0%, rgba(14,13,18,0.94) 100%)',
                  borderColor: on ? node.color : 'rgba(255,255,255,0.13)',
                  boxShadow: on
                    ? `0 22px 42px -14px ${node.color}40, 0 5px 0 0 ${node.color}66, inset 0 1px 1px rgba(255,255,255,0.28)`
                    : '0 16px 32px -16px rgba(0,0,0,0.7), 0 4px 0 0 rgba(255,255,255,0.07), inset 0 1px 0 rgba(255,255,255,0.14)',
                }}
                className="group relative flex cursor-pointer flex-col justify-between rounded-card border p-5 transition-colors duration-200"
              >
                {/* Top 3D Specular Laser Edge */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-full transition-opacity duration-200"
                  style={{
                    background: `linear-gradient(90deg, transparent 0%, ${node.color} 50%, transparent 100%)`,
                    opacity: on ? 1 : 0.45,
                  }}
                />

                <div>
                  {/* Header Row: Flat Containerless Icon + Live Protocol Badge */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <EngineFlatGlyph engine={node.key} size={28} color={node.color} />
                      <div>
                        <h3 className="text-sub font-bold leading-tight tracking-tight text-white">
                          {node.name}
                        </h3>
                        <p className="mt-0.5 font-mono text-mono-xs text-white/55">
                          {node.protocol}
                        </p>
                      </div>
                    </div>

                    <span
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-mono-xs font-semibold"
                      style={{
                        backgroundColor: `${node.color}1F`,
                        color: node.color,
                        border: `1px solid ${node.color}4D`,
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: node.color }}
                      />
                      {isPinged ? (isAr ? 'تم الإرسال ✓' : 'PING 200 OK') : node.latency}
                    </span>
                  </div>

                  {/* Role Description */}
                  <p className="mt-3 text-xs font-medium leading-relaxed text-white/80">
                    {isAr ? node.roleAr : node.roleEn}
                  </p>
                </div>

                {/* Spec Chips */}
                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3">
                  {specs.map((spec) => (
                    <span
                      key={spec}
                      className={cn(
                        'rounded-sm border px-2 py-0.5 font-mono text-mono-xs transition-colors',
                        on
                          ? 'border-white/20 bg-white/10 text-white'
                          : 'border-white/10 bg-white/[0.04] text-white/65',
                      )}
                    >
                      {spec}
                    </span>
                  ))}
                </div>
              </motion.article>
            );
          })}
        </div>

        {/* Bottom Interactive Live Endpoint Console */}
        <div className="relative z-10 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-in border border-white/15 bg-ink-900/90 px-4 py-3 font-mono text-mono-xs text-white/85">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: activeNode.color, boxShadow: `0 0 8px ${activeNode.color}` }}
            />
            <span className="font-semibold text-white">{activeNode.name}:</span>
            <span className="text-white/75">{activeNode.endpoint}</span>
          </div>
          <span className="ltr-num font-semibold" style={{ color: activeNode.color }}>
            LATENCY: {activeNode.latency} · ZERO VENDOR LOCK-IN
          </span>
        </div>
      </div>
    </div>
  );
}
