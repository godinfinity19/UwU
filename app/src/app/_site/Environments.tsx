'use client';
/* eslint-disable @next/next/no-img-element */

import { motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';

import { getSiteContent, type EnvironmentNode, type EnvironmentNodeId } from './content';
import { cn } from '@/lib/cn';
import { ENGINE_ORDER, stateOf } from '@/lib/engines/registry';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Logomark } from '@/components/ui/Icon';
import { SoonBadge } from '@/components/ui/SoonBadge';

/**
 * The engines & infrastructure section.
 *
 * Every card is a registry item, and its state comes from `lib/engines/registry`
 * — never from this file (ADR-058). A built card shows what it really calls. A
 * Soon card stays on the page with its name and what it will do, in the locked
 * look: no accent, no glow, no float, no endpoint, no latency, and no line that
 * says a request went anywhere. Selecting a card only changes which card the
 * console describes; nothing on this page calls an engine.
 */

/** Accent per item, painted only while the item is built. */
const ACCENT: Record<EnvironmentNodeId, string> = {
  n8n: '#FF6D5A',
  make: '#A855F7',
  zapier: '#FF4F00',
  albato: '#38BDF8',
  managedServers: '#FF6D5A',
  storage: '#2DD4BF',
  cloudSlots: '#2DD4BF',
  webhookApi: '#F59E0B',
};

/** Flat containerless glyphs — zero wrapper box, zero background circle. */
const GLYPHS: Record<EnvironmentNodeId, ReactNode> = {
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
  managedServers: (
    <>
      <rect x="3.5" y="4" width="17" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <rect x="3.5" y="13.5" width="17" height="6.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="7.2" cy="7.25" r="1.1" fill="currentColor" />
      <circle cx="7.2" cy="16.75" r="1.1" fill="currentColor" />
      <path d="M11 7.25h6M11 16.75h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  storage: (
    <>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="2.6" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path d="M4.5 5.5v13c0 1.45 3.36 2.6 7.5 2.6s7.5-1.15 7.5-2.6v-13" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path d="M4.5 12c0 1.45 3.36 2.6 7.5 2.6s7.5-1.15 7.5-2.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  cloudSlots: (
    <>
      <polygon points="12,2.4 20.4,7.2 20.4,16.8 12,21.6 3.6,16.8 3.6,7.2" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <polyline points="3.6,7.2 12,12 20.4,7.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <line x1="12" y1="12" x2="12" y2="21.6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
    </>
  ),
  webhookApi: (
    <>
      <circle cx="12" cy="6.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="6.5" cy="16.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="17.5" cy="16.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 8.9V12.5M12 12.5L8.2 14.8M12 12.5L15.8 14.8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="12.5" r="2" fill="currentColor" />
    </>
  ),
};

/* The four conduits run to the engine row: column centres of a 4-up grid in a
   960-wide viewBox. Engines only — the infrastructure row has its own heading. */
const CONDUIT_X = [120, 360, 600, 840] as const;

function Glyph({ id, size, color }: { id: EnvironmentNodeId; size: number; color?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden
      focusable="false"
      className={cn('shrink-0 select-none overflow-visible', !color && 'text-white/40')}
      style={color ? { color, filter: `drop-shadow(0 4px 12px ${color}55)` } : undefined}
    >
      {GLYPHS[id]}
    </svg>
  );
}

export function Environments() {
  const { locale, dir } = usePrefs();
  const reduce = useReduce();
  const { BROKER_NAME, ENVIRONMENTS, ENV_SECTION } = getSiteContent(locale);
  const [activeId, setActiveId] = useState<EnvironmentNodeId>('n8n');

  const active = ENVIRONMENTS.flatMap((group) => group.nodes).find((node) => node.id === activeId);
  if (!active) return null;
  const activeBuilt = stateOf(active.id) === 'built';

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div
        className="on-ink relative overflow-hidden rounded-canvas border border-ink-900 bg-ink-900 p-5 text-white shadow-lift sm:p-8"
        style={{
          backgroundColor: '#0B0A0E',
          backgroundImage:
            'radial-gradient(85% 65% at 50% 0%, rgba(224,79,38,0.18) 0%, rgba(56,189,248,0.08) 45%, rgba(11,10,14,0.98) 100%)',
        }}
      >
        <img
          src="/site/workflow-dag.jpg"
          alt=""
          aria-hidden
          loading="lazy"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 mix-blend-screen"
        />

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

        {/* Top bar: what is selected, and the engine count — derived, never typed */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <Glyph id={active.id} size={22} color={activeBuilt ? ACCENT[active.id] : undefined} />
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-white/80">
              {ENV_SECTION.hint}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 font-mono text-mono-xs font-semibold text-white/90">
            {ENV_SECTION.engineTally}
          </span>
        </div>

        {/* The broker core and its conduits to the engine row. Not a button: there
            is nothing on this page for it to send. */}
        <div className="relative z-10 my-6 flex flex-col items-center">
          <motion.div
            animate={reduce ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 4.6, ease: EASE, repeat: Infinity }}
            className="relative z-20 flex items-center gap-3.5 rounded-2xl border border-white/20 px-5 py-3 text-start shadow-lift"
            style={{
              background: 'linear-gradient(145deg, rgba(30,28,36,0.95) 0%, rgba(14,13,18,0.98) 100%)',
              boxShadow:
                '0 20px 44px -12px rgba(224,79,38,0.33), 0 4px 0 0 rgba(255,255,255,0.12), inset 0 1px 1px rgba(255,255,255,0.3)',
              transform: 'perspective(900px) rotateX(12deg)',
            }}
          >
            <Logomark size={26} />
            <div>
              <p className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-brand-lift">
                {ENV_SECTION.coreKicker}
              </p>
              <p className="text-sm font-bold tracking-tight text-white">{ENV_SECTION.coreTitle}</p>
            </div>
          </motion.div>

          <svg
            viewBox="0 0 960 76"
            className="pointer-events-none hidden h-[76px] w-full max-w-[960px] overflow-visible lg:block"
            aria-hidden
          >
            {ENGINE_ORDER.map((id, i) => {
              /* RTL lays the grid out from the right, so the conduits follow it */
              const column = dir === 'rtl' ? CONDUIT_X.length - 1 - i : i;
              const x = CONDUIT_X[column] ?? CONDUIT_X[0];
              const built = stateOf(id) === 'built';
              const lit = built && id === activeId;
              return (
                <g key={id}>
                  <path
                    d={`M480,0 C480,38 ${x},32 ${x},74`}
                    fill="none"
                    stroke={lit ? ACCENT[id] : built ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.12)'}
                    strokeWidth={lit ? 2.8 : 1.2}
                    strokeDasharray={lit ? undefined : '4 4'}
                  />
                  <circle
                    cx={x}
                    cy={74}
                    r={lit ? 4.8 : 2.8}
                    fill={lit ? ACCENT[id] : built ? 'rgba(255,255,255,0.35)' : 'none'}
                    stroke={built ? undefined : 'rgba(255,255,255,0.3)'}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="relative z-10 flex flex-col gap-6">
          {ENVIRONMENTS.map((group) => (
            <section key={group.title}>
              <h3 className="mb-3 font-mono text-mono-xs font-semibold uppercase tracking-widest text-white/60">
                {group.title}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" style={{ perspective: '1200px' }}>
                {group.nodes.map((node, i) => (
                  <NodeCard
                    key={node.id}
                    node={node}
                    name={BROKER_NAME(node.id)}
                    index={i}
                    on={node.id === activeId}
                    tiltSign={dir === 'rtl' ? -1 : 1}
                    onSelect={() => setActiveId(node.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* The console describes the selected card: its real call when built, and
            plainly that nothing runs when it is not. */}
        <div className="relative z-10 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-in border border-white/15 bg-ink-900/90 px-4 py-3 font-mono text-mono-xs text-white/85">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn('h-2 w-2 shrink-0 rounded-full', !activeBuilt && 'bg-white/30')}
              style={
                activeBuilt
                  ? { backgroundColor: ACCENT[active.id], boxShadow: `0 0 8px ${ACCENT[active.id]}` }
                  : undefined
              }
            />
            <span className="font-semibold text-white">
              <bdi>{BROKER_NAME(active.id)}</bdi>:
            </span>
            <span className={cn('truncate text-white/75', activeBuilt && active.call && 'ltr')}>
              {activeBuilt && active.call ? active.call : ENV_SECTION.notBuilt}
            </span>
          </div>
          <SoonBadge id={active.id} />
        </div>
      </div>
    </div>
  );
}

function NodeCard({
  node,
  name,
  index,
  on,
  tiltSign,
  onSelect,
}: {
  node: EnvironmentNode;
  name: string;
  index: number;
  on: boolean;
  tiltSign: 1 | -1;
  onSelect: () => void;
}) {
  const reduce = useReduce();
  const built = stateOf(node.id) === 'built';
  const accent = ACCENT[node.id];
  const tiltY = (index % 4 === 0 ? 4 : index % 4 === 3 ? -4 : 0) * tiltSign;

  /* Only a built card floats and lifts. A Soon card sits still: movement on it
     would read as something running. */
  const animate = !built || reduce ? undefined : { y: on ? -6 : [0, -3, 0] };

  return (
    <motion.article
      onMouseEnter={onSelect}
      onClick={onSelect}
      animate={animate}
      transition={{ duration: on ? 0.28 : 5.2 + index * 0.45, ease: EASE, repeat: on ? 0 : Infinity }}
      style={{
        transform: `rotateX(7deg) rotateY(${tiltY}deg)`,
        transformStyle: 'preserve-3d',
        ...(built
          ? {
              background: on
                ? 'linear-gradient(155deg, rgba(32,30,39,0.96) 0%, rgba(16,15,20,0.98) 100%)'
                : 'linear-gradient(155deg, rgba(24,23,30,0.88) 0%, rgba(14,13,18,0.94) 100%)',
              borderColor: on ? accent : 'rgba(255,255,255,0.13)',
              boxShadow: on
                ? `0 22px 42px -14px ${accent}40, 0 5px 0 0 ${accent}66, inset 0 1px 1px rgba(255,255,255,0.28)`
                : '0 16px 32px -16px rgba(0,0,0,0.7), 0 4px 0 0 rgba(255,255,255,0.07), inset 0 1px 0 rgba(255,255,255,0.14)',
            }
          : { background: 'rgba(20,19,24,0.72)' }),
      }}
      className={cn(
        'group relative flex cursor-default flex-col justify-between rounded-card border p-5 transition-colors duration-200',
        !built && (on ? 'border-dashed border-white/40' : 'border-dashed border-white/20'),
      )}
    >
      {built ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-full transition-opacity duration-200"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${accent} 50%, transparent 100%)`,
            opacity: on ? 1 : 0.45,
          }}
        />
      ) : null}

      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Glyph id={node.id} size={28} color={built ? accent : undefined} />
            <div className="min-w-0">
              <h4 className={cn('text-sub font-bold leading-tight tracking-tight', built ? 'text-white' : 'text-white/80')}>
                <bdi>{name}</bdi>
              </h4>
              {built && node.protocol ? (
                <p className="ltr mt-0.5 font-mono text-mono-xs text-white/55">{node.protocol}</p>
              ) : null}
            </div>
          </div>
          <SoonBadge id={node.id} />
        </div>

        <p className={cn('mt-3 text-xs font-medium leading-relaxed', built ? 'text-white/80' : 'text-white/60')}>
          {node.role}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3">
        {node.specs.map((spec) => (
          <span
            key={spec}
            className={cn(
              'rounded-sm border px-2 py-0.5 font-mono text-mono-xs transition-colors',
              !built
                ? 'border-dashed border-white/15 text-white/50'
                : on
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
}
