'use client';

import { AnimatePresence, motion, useAnimationFrame, type Variants } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  getSiteContent,
  WORKFLOW_STAGES,
  type WorkflowStage,
  type WorkflowStageKey,
} from './content';
import { cn } from '@/lib/cn';
import { DUR, EASE, T } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

const CYCLE = 3200;
const FADE = 0.9;
const BEAT = 0.95;

const BOX_W = 232;
const BOX_H = 48;
const CARD_H = 380;
const BAND_W = 623;

const swapFlat: Variants = {
  enter: { opacity: 0, y: 0 },
  center: { opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE } },
  exit: { opacity: 0, y: 0, transition: { duration: DUR.fast, ease: EASE } },
};

const swapDir: Variants = {
  enter: (t = 1) => ({ opacity: 0, y: 16 * (t || 1) }),
  center: { opacity: 1, y: 0, transition: T.swap },
  exit: (t = 1) => ({
    opacity: 0,
    y: -12 * (t || 1),
    transition: { duration: DUR.fast, ease: EASE },
  }),
};

type Step = { i: number; d: 1 | -1 };

const SOURCES: { key: WorkflowStageKey; inset: number; y: number }[] = [
  { key: 'brainstorm', inset: 0.14, y: 0.09 },
  { key: 'workflow', inset: 0.21, y: 0.3 },
  { key: 'cognition', inset: 0.0, y: 0.525 },
  { key: 'mesh', inset: 0.04, y: 0.815 },
  { key: 'autonomous', inset: 0.48, y: 0.865 },
];

const DRIFT = [
  { ax: 10, ay: 11, px: 9.4, py: 11.7, rot: 1.0, pr: 14.3, ox: 0.0, oy: 1.1, or: 0.5 },
  { ax: 12, ay: 9, px: 10.8, py: 8.9, rot: 1.2, pr: 13.1, ox: 2.2, oy: 0.4, or: 2.9 },
  { ax: 9, ay: 12, px: 11.9, py: 10.3, rot: 0.9, pr: 15.1, ox: 4.1, oy: 2.7, or: 1.7 },
  { ax: 7, ay: 10, px: 8.7, py: 12.4, rot: 1.1, pr: 10.1, ox: 1.4, oy: 5.0, or: 4.3 },
  { ax: 8, ay: 9, px: 12.3, py: 9.6, rot: 1.0, pr: 11.2, ox: 3.3, oy: 3.6, or: 3.1 },
];

const nextStep = ({ i, d }: Step): Step => {
  const last = SOURCES.length - 1;
  const turned: 1 | -1 = i + d > last ? -1 : i + d < 0 ? 1 : d;
  return { i: i + turned, d: turned };
};

const stageOf = (key: WorkflowStageKey) => WORKFLOW_STAGES.find((s) => s.key === key);

const tint = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

const deepen = (hex: string, t: number) => {
  const n = parseInt(hex.slice(1), 16);
  const toward = (c: number, to: number) => Math.round(c + (to - c) * t);
  return `rgb(${toward((n >> 16) & 255, 24)},${toward((n >> 8) & 255, 23)},${toward(n & 255, 26)})`;
};

const gradientOf = (s: WorkflowStage) =>
  `linear-gradient(152deg, ${s.color} 0%, ${s.deep} 46%, #0E0D10 100%)`;

/**
 * Bespoke geometric & architectural SVG glyphs representing the 5 pillars of
 * the UwUMat9 Cognitive Automation Broker.
 */
const WORKFLOW_GLYPHS: Record<WorkflowStageKey, ReactNode> = {
  // 1 · Cognitive Brainstorming & Intent Parsing: Isometric Hex-Prism + Neural Spark Core
  brainstorm: (
    <>
      <polygon
        points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeOpacity="0.85"
      />
      <line x1="12" y1="2.2" x2="12" y2="7.2" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <line x1="20.5" y1="7.1" x2="16.2" y2="9.6" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <line x1="20.5" y1="16.9" x2="16.2" y2="14.4" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <line x1="12" y1="21.8" x2="12" y2="16.8" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <line x1="3.5" y1="16.9" x2="7.8" y2="14.4" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <line x1="3.5" y1="7.1" x2="7.8" y2="9.6" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.55" />
      <path
        d="M12 6.2C12.8 9.8 14.2 11.2 17.8 12C14.2 12.8 12.8 14.2 12 17.8C11.2 14.2 9.8 12.8 6.2 12C9.8 11.2 11.2 9.8 12 6.2Z"
        fill="currentColor"
      />
    </>
  ),

  // 2 · Multi-Engine Workflow DAG: Directed Acyclic Graph Routing Matrix
  workflow: (
    <>
      <path
        d="M6.2 12 C9 12, 9.2 6.2, 12 6.2 C14.8 6.2, 15 12, 17.8 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M6.2 12 C9 12, 9.2 17.8, 12 17.8 C14.8 17.8, 15 12, 17.8 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeOpacity="0.75"
      />
      <line x1="6.2" y1="12" x2="17.8" y2="12" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 2" strokeOpacity="0.6" />
      <polygon points="4.5,9.4 7.1,12 4.5,14.6 1.9,12" fill="currentColor" />
      <polygon points="12,3.6 14.6,6.2 12,8.8 9.4,6.2" fill="currentColor" />
      <polygon points="12,15.2 14.6,17.8 12,20.4 9.4,17.8" fill="currentColor" />
      <circle cx="19.5" cy="12" r="2.6" fill="currentColor" />
    </>
  ),

  // 3 · Human-Grade AI Cognition: Geodesic Neural Cortex & Synaptic Core
  cognition: (
    <>
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.2" strokeOpacity="0.7" />
      <polygon
        points="12,4.4 18.6,8.2 18.6,15.8 12,19.6 5.4,15.8 5.4,8.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <line x1="12" y1="4.4" x2="12" y2="19.6" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.45" />
      <line x1="5.4" y1="8.2" x2="18.6" y2="15.8" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.45" />
      <line x1="18.6" y1="8.2" x2="5.4" y2="15.8" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.45" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
      <circle cx="12" cy="4.4" r="1.4" fill="currentColor" />
      <circle cx="18.6" cy="8.2" r="1.4" fill="currentColor" />
      <circle cx="18.6" cy="15.8" r="1.4" fill="currentColor" />
      <circle cx="12" cy="19.6" r="1.4" fill="currentColor" />
      <circle cx="5.4" cy="15.8" r="1.4" fill="currentColor" />
      <circle cx="5.4" cy="8.2" r="1.4" fill="currentColor" />
    </>
  ),

  // 4 · Universal API & Cloud Mesh: Isometric 3D Tesseract / Lattice Cube
  mesh: (
    <>
      <polygon
        points="12,2.4 20.4,7.2 20.4,16.8 12,21.6 3.6,16.8 3.6,7.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <polygon
        points="12,7.2 16.2,9.6 16.2,14.4 12,16.8 7.8,14.4 7.8,9.6"
        fill="currentColor"
        fillOpacity="0.24"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <polyline points="3.6,7.2 12,12 20.4,7.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <line x1="12" y1="12" x2="12" y2="21.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="12" cy="12" r="2.1" fill="currentColor" />
    </>
  ),

  // 5 · Self-Healing Autonomous Execution: Precision Gyroscope & Telemetry Shield
  autonomous: (
    <>
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <ellipse
        cx="12"
        cy="12"
        rx="9.2"
        ry="4.1"
        transform="rotate(32 12 12)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.75"
      />
      <ellipse
        cx="12"
        cy="12"
        rx="9.2"
        ry="4.1"
        transform="rotate(-32 12 12)"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.75"
      />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" />
    </>
  ),
};

function WorkflowGeometricTile({
  stage,
  size,
}: {
  stage: WorkflowStage;
  size: number;
}) {
  const radius = Math.round(size * 0.28);
  const glyphSize = Math.round(size * 0.58);

  return (
    <span
      aria-hidden
      className="relative inline-grid shrink-0 place-items-center select-none overflow-hidden"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `radial-gradient(115% 95% at 28% 18%, ${stage.color} 0%, ${stage.deep} 68%, #0E0D10 100%)`,
        boxShadow: `0 ${Math.round(size * 0.16)}px ${Math.round(size * 0.32)}px -${Math.round(size * 0.08)}px ${tint(stage.color, 0.45)}, inset 0 1.5px 2px rgba(255,255,255,0.42), inset 0 -2px 4px rgba(0,0,0,0.45)`,
        color: '#FFFFFF',
      }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-[10%] top-[5%] h-[38%] rounded-full"
        style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,0.34) 0%, rgba(255,255,255,0) 100%)',
        }}
      />
      <svg
        viewBox="0 0 24 24"
        width={glyphSize}
        height={glyphSize}
        aria-hidden
        focusable="false"
        className="relative drop-shadow-sm"
      >
        {WORKFLOW_GLYPHS[stage.key]}
      </svg>
    </span>
  );
}

export function Mechanics() {
  const reduce = useReduce();
  const { locale, dir } = usePrefs();
  const { WORKFLOW_STAGES: stages } = getSiteContent(locale);
  const [step, setStep] = useState<Step>({ i: 0, d: 1 });
  const { i, d: travel } = step;
  const root = useRef<HTMLDivElement>(null);
  const sign = dir === 'rtl' ? -1 : 1;

  useEffect(() => {
    const id = window.setInterval(() => {
      const el = root.current;
      if (!el) return;
      if (document.visibilityState === 'hidden') return;
      if (el.matches(':hover')) return;
      if (el.contains(document.activeElement)) return;
      setStep(nextStep);
    }, CYCLE);
    return () => window.clearInterval(id);
  }, []);

  const pick = (n: number) =>
    setStep((s) => (n === s.i ? s : { i: n, d: n < s.i ? -1 : 1 }));

  const activeKey = SOURCES[i]?.key;
  const active = activeKey ? stages.find((m) => m.key === activeKey) : undefined;
  if (!active || !activeKey) return null;

  return (
    <div ref={root} className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="grid items-center gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <ProviderCard
            active={active}
            index={i}
            travel={travel}
            sign={sign}
            reduce={!!reduce}
            onPick={pick}
          />
        </div>

        <div className="hidden lg:col-span-7 lg:block">
          <Constellation
            index={i}
            activeKey={activeKey}
            sign={sign}
            reduce={!!reduce}
            onPick={pick}
          />
        </div>

        <ul className="flex flex-col gap-2 lg:hidden">
          {SOURCES.map((s, idx) => {
            const stage = stages.find((m) => m.key === s.key);
            return stage ? (
              <li key={s.key}>
                <SourceBox
                  stage={stage}
                  on={s.key === activeKey}
                  reduce={!!reduce}
                  onClick={() => pick(idx)}
                />
              </li>
            ) : null;
          })}
        </ul>
      </div>
    </div>
  );
}

function ProviderCard({
  active,
  index,
  travel,
  sign,
  reduce,
  onPick,
}: {
  active: WorkflowStage;
  index: number;
  travel: 1 | -1;
  sign: 1 | -1;
  reduce: boolean;
  onPick: (n: number) => void;
}) {
  const { locale } = usePrefs();
  const { MECHANICS, WORKFLOW_STAGES: stages } = getSiteContent(locale);
  const swap = reduce ? swapFlat : swapDir;
  const lo = `${-100 * sign}%`;
  const hi = `${300 * sign}%`;
  return (
    <div className="on-ink relative flex flex-col justify-between gap-4 overflow-hidden rounded-canvas border border-ink-900 bg-ink-900 p-5 text-start shadow-lift lg:min-h-[240px]">
      {SOURCES.map((s, n) => {
        const stage = stages.find((m) => m.key === s.key);
        return stage ? (
          <motion.span
            key={s.key}
            aria-hidden
            className="absolute inset-0"
            style={{ background: gradientOf(stage) }}
            initial={false}
            animate={{ opacity: n === index ? 1 : 0 }}
            transition={{ duration: reduce ? DUR.fast : FADE, ease: EASE }}
          />
        ) : null;
      })}

      <span
        aria-hidden
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(180deg, rgba(14,13,16,0.58) 0%, rgba(14,13,16,0.88) 100%)',
        }}
      />
      <span aria-hidden className="hatch-lt absolute inset-0 opacity-[0.06]" />

      <motion.span
        key={`ring-${index}`}
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-canvas border-2"
        style={{ borderColor: active.color }}
        initial={{ opacity: 0.9 }}
        animate={{ opacity: 0 }}
        transition={{ duration: reduce ? 0.55 : 0.72, ease: EASE }}
      />

      {reduce ? null : (
        <motion.span
          key={`sweep-${index}`}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 start-0 w-1/3"
          style={{
            background:
              'linear-gradient(100deg, transparent 0%, rgba(255,255,255,0.20) 50%, transparent 100%)',
          }}
          initial={{ x: travel > 0 ? lo : hi, opacity: 0 }}
          animate={{ x: travel > 0 ? hi : lo, opacity: [0, 1, 1, 0] }}
          transition={{
            duration: BEAT,
            ease: EASE,
            opacity: { duration: BEAT, times: [0, 0.14, 0.78, 1], ease: EASE },
          }}
        />
      )}

      <div className="relative flex items-center justify-between gap-2">
        <p className="eyebrow text-white/75">{MECHANICS.cardKicker}</p>
        <span className="rounded-pill border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-mono-xs text-white/90">
          {active.tag}
        </span>
      </div>

      <AnimatePresence mode="wait" initial={false} custom={travel}>
        <motion.div
          key={active.key}
          custom={travel}
          variants={swap}
          initial="enter"
          animate="center"
          exit="exit"
          className="relative"
        >
          <div className="flex items-center gap-3">
            <motion.span
              className="block shrink-0"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.68, rotate: -10 * travel }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: 0 }}
              transition={{
                duration: reduce ? DUR.fast : 0.54,
                ease: EASE,
                delay: reduce ? 0 : 0.05,
              }}
            >
              <WorkflowGeometricTile stage={active} size={46} />
            </motion.span>
            <span className="text-tile font-bold leading-[1.18] tracking-tight text-white">
              {active.label}
            </span>
          </div>
          <p className="mt-2.5 min-h-[64px] max-w-[46ch] text-body leading-relaxed text-white/85">
            {active.copy}
          </p>
        </motion.div>
      </AnimatePresence>

      <div className="relative flex items-center justify-between gap-4">
        <span className="flex items-center gap-[5px]">
          {SOURCES.map((s, n) => {
            const stage = stages.find((m) => m.key === s.key);
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => onPick(n)}
                aria-label={stage?.label ?? s.key}
                aria-pressed={n === index}
                className="grid h-[24px] place-items-center px-1 outline-offset-2"
              >
                <motion.span
                  aria-hidden
                  className="block h-[3px] rounded-full"
                  initial={false}
                  animate={{
                    width: n === index ? 20 : 6,
                    backgroundColor: n === index ? '#FFFFFF' : 'rgba(255,255,255,0.42)',
                  }}
                  transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
                />
              </button>
            );
          })}
        </span>

        <p className="flex shrink-0 items-center gap-2 font-mono text-mono-lg text-white/75">
          <Icon name="sparkles" size={13} />
          {MECHANICS.cardFoot}
        </p>
      </div>
    </div>
  );
}

function Constellation({
  index,
  activeKey,
  sign,
  reduce,
  onPick,
}: {
  index: number;
  activeKey: WorkflowStageKey;
  sign: 1 | -1;
  reduce: boolean;
  onPick: (n: number) => void;
}) {
  const { locale } = usePrefs();
  const { WORKFLOW_STAGES: stages } = getSiteContent(locale);
  const band = useRef<HTMLDivElement>(null);
  const boxes = useRef<(HTMLDivElement | null)[]>([]);
  const ropes = useRef<(SVGPathElement | null)[]>([]);
  const pulse = useRef<SVGPathElement | null>(null);
  const activeStage = stages.find((m) => m.key === activeKey);
  const [size, setSize] = useState({ w: BAND_W, h: CARD_H });

  useEffect(() => {
    const el = band.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      setSize({ w, h });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const restOf = (n: number) => {
    const s = SOURCES[n];
    if (!s) return { x: 0, y: 0 };
    return { x: size.w - s.inset * size.w - BOX_W, y: s.y * size.h };
  };

  const pathFor = (n: number, dx: number, dy: number, rot: number) => {
    const { x, y } = restOf(n);
    const rad = (rot * Math.PI) / 180;
    const ex = x + dx + (BOX_W / 2) * (1 - Math.cos(rad));
    const ey = y + dy - (BOX_W / 2) * Math.sin(rad);
    const mid = size.h / 2;
    return `M0,${mid} C${(ex * 0.42).toFixed(1)},${mid} ${(ex * 0.66).toFixed(1)},${ey.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
  };

  useAnimationFrame((t) => {
    if (reduce) return;
    const sec = t / 1000;

    for (let n = 0; n < SOURCES.length; n += 1) {
      const d = DRIFT[n];
      if (!d) continue;
      const dx = d.ax * Math.sin((sec / d.px) * Math.PI * 2 + d.ox);
      const dy = d.ay * Math.sin((sec / d.py) * Math.PI * 2 + d.oy);
      const rot = d.rot * Math.sin((sec / d.pr) * Math.PI * 2 + d.or);

      const box = boxes.current[n];
      if (box)
        box.style.transform = `translate(${(sign * dx).toFixed(2)}px, ${dy.toFixed(2)}px) rotate(${(sign * rot).toFixed(2)}deg)`;

      const d2 = pathFor(n, dx, dy, rot);
      ropes.current[n]?.setAttribute('d', d2);
      if (n === index) pulse.current?.setAttribute('d', d2);
    }
  });

  return (
    <div ref={band} className="relative" style={{ minHeight: CARD_H }}>
      <svg
        viewBox={`0 0 ${Math.max(1, size.w)} ${Math.max(1, size.h)}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full overflow-visible rtl:scale-x-[-1]"
        aria-hidden
      >
        {SOURCES.map((s, n) => {
          const stage = stageOf(s.key);
          const on = s.key === activeKey;
          if (!stage) return null;
          return (
            <motion.path
              key={s.key}
              ref={(el) => {
                ropes.current[n] = el;
              }}
              d={pathFor(n, 0, 0, 0)}
              fill="none"
              stroke={on ? stage.color : '#DCDAD5'}
              strokeWidth={1}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              initial={false}
              animate={{ strokeOpacity: on ? 1 : 0.45, strokeWidth: on ? 2.2 : 1 }}
              transition={{ duration: reduce ? 0 : DUR.swap, ease: EASE }}
            />
          );
        })}

        {reduce || !activeStage ? null : (
          <motion.path
            key={activeKey}
            ref={(el) => {
              pulse.current = el;
            }}
            d={pathFor(index, 0, 0, 0)}
            fill="none"
            stroke={activeStage.color}
            strokeWidth={2.5}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={{ pathLength: 0.14, pathSpacing: 0.86, pathOffset: 1, opacity: 0 }}
            animate={{
              pathLength: 0.14,
              pathSpacing: 0.86,
              pathOffset: 0,
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              duration: 1.25,
              ease: 'linear',
              repeat: 1,
              repeatDelay: 0.25,
              opacity: {
                duration: 1.25,
                times: [0, 0.1, 0.78, 1],
                ease: EASE,
                repeat: 1,
                repeatDelay: 0.25,
              },
            }}
          />
        )}

        <circle
          cx={0}
          cy={size.h / 2}
          r={4.5}
          fill="#FBFAF7"
          stroke={activeStage?.color ?? '#DCDAD5'}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {SOURCES.map((s, n) => {
        const stage = stages.find((m) => m.key === s.key);
        if (!stage) return null;
        return (
          <div
            key={s.key}
            ref={(el) => {
              boxes.current[n] = el;
            }}
            className="absolute"
            style={{
              width: BOX_W,
              insetInlineEnd: `${s.inset * 100}%`,
              top: `calc(${s.y * 100}% - ${BOX_H / 2}px)`,
            }}
          >
            <SourceBox
              stage={stage}
              on={s.key === activeKey}
              reduce={reduce}
              onClick={() => onPick(n)}
            />
          </div>
        );
      })}
    </div>
  );
}

function SourceBox({
  stage,
  on,
  reduce,
  onClick,
}: {
  stage: WorkflowStage;
  on: boolean;
  reduce: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={false}
      animate={{
        borderColor: on ? stage.color : 'rgb(231,229,224)',
        backgroundColor: on ? tint(stage.color, 0.06) : '#FFFFFF',
        boxShadow: on
          ? '0 1px 2px rgba(24,23,26,0.05), 0 12px 28px -14px rgba(24,23,26,0.26)'
          : '0 1px 2px rgba(24,23,26,0.03), 0 6px 18px -14px rgba(24,23,26,0.10)',
        y: reduce ? 0 : on ? -3 : 0,
      }}
      transition={{
        duration: DUR.swap,
        ease: EASE,
        y: { duration: reduce ? 0 : 0.44, ease: EASE },
      }}
      style={{ height: BOX_H }}
      className="relative flex w-full cursor-pointer items-center gap-3 overflow-hidden rounded-in border px-3.5 text-start"
    >
      <motion.span
        aria-hidden
        className="absolute inset-y-0 start-0 w-[3px]"
        initial={false}
        animate={{ backgroundColor: deepen(stage.color, 0.35), opacity: on ? 1 : 0 }}
        transition={{ duration: DUR.swap, ease: EASE }}
      />
      <WorkflowGeometricTile stage={stage} size={32} />
      <span
        className={cn(
          'relative truncate text-xs font-semibold transition-colors duration-300 ease-brand sm:text-card',
          on ? 'text-ink-900' : 'text-ink-600',
        )}
      >
        {stage.label}
      </span>
      <Icon
        name="check"
        size={15}
        className={cn(
          'relative ms-auto shrink-0 transition-opacity duration-300 ease-brand',
          on ? 'opacity-100' : 'opacity-25',
        )}
        style={{ color: on ? deepen(stage.color, 0.35) : undefined }}
      />
    </motion.button>
  );
}

