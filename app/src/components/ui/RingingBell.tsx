'use client';

/**
 * ── A bell that rings when something new arrives (the owner's word of 2026-11-18, ADR-124) ──
 *
 * Kokonut UI's Bell Button (`kokonutui.com/docs/buttons/bell-button`, MIT, by @dorianbaffier), its physics kept: the
 * bell and its clapper are two pendulums on one pivot, coupled by nothing but collisions — the swinging bell catches
 * the clapper with its lip and flings it across to strike the other side, and a strike hard enough flares two short
 * arcs on that side. Stepped at 240 Hz: bell 380 / 5, clapper 150 / 4, lip 13°, restitution 0.45, recoil 0.18, a
 * strike from 260 °/s, a ring kicked at 600, a brush of the pointer at 160. Here it is the dashboard's activity bell:
 * it rings when `rings` grows (new alerts), sways when a pointer brushes it, and stays still under reduced motion,
 * where the arcs flare once instead. Decorative: the button that holds it says what it is.
 */

import { useCallback, useEffect, useRef } from 'react';

import { useReduce } from '@/components/motion/reduce';

const STEP = 1 / 240;
const BELL_STIFFNESS = 380;
const BELL_DAMPING = 5;
const CLAPPER_STIFFNESS = 150;
const CLAPPER_DAMPING = 4;
const LIP = 13;
const RESTITUTION = 0.45;
const RECOIL = 0.18;
const STRIKE_SPEED = 260;
const RING_KICK = 600;
const NUDGE_KICK = 160;
const REST = 0.05;
const PIVOT = { x: 12, y: 2.5 };
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
/** a pointer brushing past sways it at most this often (ms) */
const NUDGE_GAP_MS = 700;

export function RingingBell({ rings, size = 16 }: { rings: number; size?: number }) {
  const reduce = useReduce();
  const bellRef = useRef<SVGGElement>(null);
  const clapperRef = useRef<SVGPathElement>(null);
  const leftWave = useRef<SVGPathElement>(null);
  const rightWave = useRef<SVGPathElement>(null);
  const sim = useRef({ bell: 0, bellSpeed: 0, clapper: 0, clapperSpeed: 0, raf: 0, last: 0, carry: 0, lastNudge: 0 });
  const seenRings = useRef(rings);

  const draw = useCallback(() => {
    const s = sim.current;
    bellRef.current?.setAttribute('transform', `rotate(${s.bell.toFixed(2)} ${PIVOT.x} ${PIVOT.y})`);
    clapperRef.current?.setAttribute('transform', `rotate(${s.clapper.toFixed(2)} ${PIVOT.x} ${PIVOT.y})`);
  }, []);

  // two short arcs flare out on the side that was struck
  const flare = useCallback((side: 1 | -1, strength: number) => {
    const wave = side > 0 ? rightWave.current : leftWave.current;
    if (!wave?.animate) return;
    const peak = Math.min(1, 0.45 + strength * 0.55);
    wave.animate(
      [
        { opacity: peak, transform: 'translateX(0px)' },
        { opacity: 0, transform: `translateX(${side * 3}px)` },
      ],
      { duration: 420, easing: EASE_OUT },
    );
  }, []);

  // one step of both pendulums, and a clapper hit resolved
  const step = useCallback(() => {
    const s = sim.current;
    s.bellSpeed += (-s.bell * BELL_STIFFNESS - s.bellSpeed * BELL_DAMPING) * STEP;
    s.bell += s.bellSpeed * STEP;
    s.clapperSpeed += (-s.clapper * CLAPPER_STIFFNESS - s.clapperSpeed * CLAPPER_DAMPING) * STEP;
    s.clapper += s.clapperSpeed * STEP;
    const relative = s.clapper - s.bell;
    if (Math.abs(relative) <= LIP) return;
    const side = relative > 0 ? 1 : -1;
    const impact = (s.clapperSpeed - s.bellSpeed) * side;
    s.clapper = s.bell + side * LIP;
    if (impact <= 0) return;
    s.clapperSpeed -= side * impact * (1 + RESTITUTION);
    s.bellSpeed += side * impact * RECOIL;
    if (impact > STRIKE_SPEED) flare(side, impact / 1600);
  }, [flare]);

  const tick = useCallback(
    (now: number) => {
      const s = sim.current;
      s.raf = 0;
      const elapsed = s.last ? Math.min((now - s.last) / 1000, 0.05) : STEP;
      s.last = now;
      s.carry += elapsed;
      while (s.carry >= STEP) {
        step();
        s.carry -= STEP;
      }
      draw();
      const energy = Math.abs(s.bell) + Math.abs(s.bellSpeed) * 0.02 + Math.abs(s.clapper) + Math.abs(s.clapperSpeed) * 0.02;
      if (energy < REST) {
        Object.assign(s, { bell: 0, bellSpeed: 0, clapper: 0, clapperSpeed: 0, last: 0 });
        draw();
        return;
      }
      s.raf = requestAnimationFrame(tick);
    },
    [draw, step],
  );

  const kick = useCallback(
    (speed: number) => {
      const s = sim.current;
      s.bellSpeed += speed;
      if (!s.raf) s.raf = requestAnimationFrame(tick);
    },
    [tick],
  );

  useEffect(() => () => cancelAnimationFrame(sim.current.raf), []);

  // more alerts than it last saw: it rings, swinging away from the clapper so the first hit sounds
  useEffect(() => {
    if (rings > seenRings.current) {
      if (reduce) {
        flare(1, 0.6);
        flare(-1, 0.6);
      } else kick(sim.current.bellSpeed >= 0 ? RING_KICK : -RING_KICK);
    }
    seenRings.current = rings;
  }, [rings, reduce, kick, flare]);

  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className="overflow-visible"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      onPointerEnter={(event) => {
        const s = sim.current;
        if (reduce || event.pointerType !== 'mouse' || event.timeStamp - s.lastNudge < NUDGE_GAP_MS) return;
        s.lastNudge = event.timeStamp;
        kick(s.bellSpeed >= 0 ? NUDGE_KICK : -NUDGE_KICK);
      }}
    >
      <path ref={rightWave} className="opacity-0" d="M21.5 4.5c1.2 1.6 1.8 3.4 1.8 5.5" />
      <path ref={leftWave} className="opacity-0" d="M2.5 4.5C1.3 6.1.7 7.9.7 10" />
      <path ref={clapperRef} d="M10.27 21a2 2 0 0 0 3.46 0" />
      <g ref={bellRef}>
        <path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33" />
      </g>
    </svg>
  );
}
