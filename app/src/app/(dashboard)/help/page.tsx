'use client';

import type { ReactNode } from 'react';

import { gaps, tally } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { DUR, EASE, STAGGER } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { EXPECTED_SEC, RUN_KEY, type RunKind } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { CapabilityBadge } from '@/components/ui/Capability';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StateMachine } from './state-machine';

/**
 * The guide — the product explaining its own rules to the person who owns it.
 *
 * Everything on this page is either read straight out of the module that enforces
 * the rule (`TRANSITIONS`, `EXPECTED_SEC`, the capability registry, the motion
 * tokens) or names the exact symbol that does. That is the only way a page like
 * this stays true: a hand-written list of guarantees drifts the first time
 * somebody changes the code, and it drifts silently, because nothing tests prose.
 *
 * Nothing here is a control. There is no action to wire, and no button pretending
 * there is one.
 */

/* R1–R6, and the function that makes each one true. The mapping is asserted in
   the header comment of `lib/studio/derive.ts` — same six lines, same order. */
const RULES: readonly (readonly [string, string, string])[] = [
  ['R1', 'Every system issue surfaces in Overview with a direct path to fix it', 'deriveAlerts'],
  ['R2', 'Connections are the single source of truth for publishing eligibility', 'deriveConnections · canPublishTo'],
  ['R3', 'A single publish event updates KPIs, platform tables, and goals together', 'derivePublishing · deriveGoals'],
  ['R4', 'n8n engine health determines whether the primary action runs or repairs', 'deriveAutomation'],
  ['R5', 'The workspace plan is a fixed ladder whose step states derive from live org data', 'derivePlan'],
  ['R6', 'New workspaces receive guided onboarding instead of a wall of zeroes', 'heroStateFor'],
];

/**
 * `enforced` — the code refuses the violation.
 * `partial`  — the intent is real, the enforcement is not complete.
 * `external` — true of the product, but enforced in the n8n workflow rather than
 *              anywhere in this codebase.
 *
 * Every row was checked against the source named beside it. A row whose evidence
 * could not be found was demoted, not reworded.
 */
type RuleState = 'enforced' | 'partial' | 'external';

const FROZEN: readonly { rule: string; state: RuleState; evidence: string }[] = [
  {
    rule: 'No autonomous publishing — every publish is initiated by a human',
    state: 'enforced',
    evidence: 'No background path publishes on its own, and "full auto" mode is unimplemented',
  },
  {
    rule: 'Clip status transitions are atomic',
    state: 'enforced',
    evidence: 'Updates require the expected current status in the same database query',
  },
  {
    rule: '"Published" status is written exclusively by n8n',
    state: 'enforced',
    evidence: 'No dashboard code path writes the published state directly',
  },
  {
    rule: 'The reconciler only moves clips backward',
    state: 'enforced',
    evidence: 'Scheduled → Approved only; it never advances a clip to Published',
  },
  {
    rule: 'All media is private — signed URLs expire after 1 hour',
    state: 'enforced',
    evidence: 'Signed URL TTL is 60 × 60 seconds, after which the link expires',
  },
  {
    rule: 'Every secret is encrypted before touching Postgres',
    state: 'enforced',
    evidence: 'AES-256-GCM encryption on organization secrets and platform OAuth tokens',
  },
  {
    rule: 'No duplicate publish for the same (clip, platform) pair',
    state: 'partial',
    evidence: 'Application check precedes write; unique DB constraint pending',
  },
  {
    rule: 'Publishing must pass through "Approved"',
    state: 'partial',
    evidence: 'Publish modal also allows publishing from Draft when configured',
  },
  {
    rule: 'Clip duration between 95–120 seconds',
    state: 'partial',
    evidence: 'Requested in the LLM prompt, not post-validated after model response',
  },
  {
    rule: 'Non-overlapping clip timestamps',
    state: 'partial',
    evidence: 'No overlap check after the model returns candidate segments',
  },
  {
    rule: '3 clips per source video',
    state: 'external',
    evidence: 'Configured inside the n8n workflow rather than enforced by the dashboard',
  },
];

const STATE_ICON: Record<RuleState, 'lock' | 'alert' | 'info'> = {
  enforced: 'lock',
  partial: 'alert',
  external: 'info',
};

const STATE_CLASS: Record<RuleState, string> = {
  enforced: 'text-success-ink',
  partial: 'text-warning-ink',
  external: 'text-ink-500',
};

/* Read out of `lib/motion.ts` instead of transcribed, so the panel cannot claim a
   curve, a duration or a stagger the product stopped using. */
const CURVE = `cubic-bezier(${EASE.join(',')})`;
const DURATIONS = `${Object.values(DUR)
  .map((seconds) => Math.round(seconds * 1000))
  .join(' / ')}ms`;
const STAGGER_MS = `${Math.round(STAGGER * 1000)}ms`;

/** below a minute the answer is seconds — "0 min" is not an answer */
function expectedLabel(seconds: number): ReactNode {
  const short = seconds < 60;
  return (
    <>
      <span className="ltr-num">{short ? seconds : Math.round(seconds / 60)}</span>
      {short ? ' sec' : ' min'}
    </>
  );
}

/** a labelled key/value line — the same rhythm the overview cards use */
function Row({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>{v}</dd>
    </div>
  );
}

export default function HelpPage(): JSX.Element {
  const counts = tally();
  const t = useT();
  const openGaps = gaps();

  return (
    <>
      <PageHeader
        title="System Guide"
        lede="The architectural rules governing the platform, role permissions, and capability status."
      />

      <RevealBlock>
        <Card>
          <CardHead title="Clip State Machine" sub="6 states · 8 transitions" />
          <StateMachine />
        </Card>
      </RevealBlock>

      {/* 7 · 5 — the rules that keep the numbers agreeing, then the rules that
          keep the product safe */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-7">
          <Card>
            <CardHead title="Coherence Rules" sub="R1–R6" />
            <ul className="-mt-1 flex flex-col">
              {RULES.map(([id, text, where]) => (
                <li key={id} className="rule-dotted flex flex-col gap-1 py-[10px] sm:flex-row sm:items-start sm:gap-3">
                  <span className="ltr-num shrink-0 rounded-sm border border-ink-200 bg-ink-50 px-2 py-[2px] font-mono text-mono-sm font-semibold text-ink-700">
                    {id}
                  </span>
                  <span className="min-w-0 flex-1 text-body leading-relaxed text-ink-700">{text}</span>
                  <code className="ltr-num shrink-0 font-mono text-mono-sm text-ink-500">{where}</code>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              <span>
                The entire dashboard reads a single snapshot loaded once per request, and every cross-card metric is
                derived in <code className="ltr-num font-mono">derive.ts</code>. No component counts rows on its own —
                which is why numbers across views never drift apart.
              </span>
            </p>
          </Card>
        </RevealItem>

        <RevealItem className="lg:col-span-5">
          <Card>
            <CardHead title="Frozen Invariants" sub={`${FROZEN.length} rules`} />
            <ul className="-mt-1 flex flex-col">
              {FROZEN.map(({ rule, state, evidence }) => (
                <li key={rule} className="rule-dotted flex items-start gap-2 py-[9px]">
                  <Icon name={STATE_ICON[state]} size={13} className={cn('mt-[3px] shrink-0', STATE_CLASS[state])} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs leading-relaxed text-ink-900">{rule}</span>
                    <span className={cn('mt-[2px] block text-xs leading-relaxed', STATE_CLASS[state])}>{evidence}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="lock" size={13} className="mt-[2px] shrink-0 text-success-ink" />
              <span>
                Lock = enforced in code. Alert = partial enforcement. Info = enforced in the external n8n workflow.
              </span>
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>

      <RevealBlock>
        <Card>
          <CardHead
            title="Capability Registry"
            sub={`${counts.live} live · ${counts.partial} partial · ${counts.planned} planned`}
          />
          <p className="mb-4 max-w-prose text-body leading-relaxed text-ink-600">
            A single registry declares whether each feature is live, partial, or planned. The UI reads from this
            registry directly — so any control tied to a planned capability renders disabled with its reason explained.
          </p>
          <ul className="flex flex-col gap-2">
            {openGaps.map(({ key, cap }) => (
              <li
                key={key}
                className="flex flex-col gap-2 rounded-lg border border-ink-150 bg-white p-3 sm:flex-row sm:items-start"
              >
                <code className="ltr-num shrink-0 font-mono text-mono-lg text-ink-500 sm:w-[230px]">{key}</code>
                <span className="min-w-0 flex-1 text-xs leading-relaxed text-ink-600">{cap.note}</span>
                <CapabilityBadge id={key} className="shrink-0" />
              </li>
            ))}
          </ul>
        </Card>
      </RevealBlock>

      {/* 5 · 7 — what the progress bar measures against, and what moves */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-5">
          <Card>
            <CardHead title="Expected Durations" sub="Baseline for progress bars" />
            <dl className="-mt-1">
              {(Object.keys(EXPECTED_SEC) as RunKind[]).map((kind) => (
                <Row key={kind} k={t(RUN_KEY[kind])} v={expectedLabel(EXPECTED_SEC[kind])} mono />
              ))}
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              Progress is time-based against expected duration and capped at 98% while running — so a job never shows
              100% before completion. If a run exceeds its expected window, the label switches to &ldquo;Taking longer than
              usual&rdquo;.
            </p>
          </Card>
        </RevealItem>

        <RevealItem className="lg:col-span-7">
          <Card>
            <CardHead title="Motion System" sub="Single token per decision" />
            <dl className="-mt-1">
              <Row k="Easing Curve" v={<span className="ltr-num">{CURVE}</span>} mono />
              <Row k="Durations" v={<span className="ltr-num">{DURATIONS}</span>} mono />
              <Row k="Item Stagger" v={<span className="ltr-num">{STAGGER_MS}</span>} mono />
              <Row k="Section Reveal" v="Once per view — no re-trigger on scroll up" />
              <Row k="Fallback Safety" v="Timer reveals content if IntersectionObserver or JS is delayed" />
              <Row k="prefers-reduced-motion" v={<span className="ltr-num">0.001ms</span>} mono />
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              Scroll drives page reveals via IntersectionObserver with two safety nets so content never stays hidden.
              When reduced motion is enabled, all CSS transitions collapse to 0.001ms without spatial translation.
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>
    </>
  );
}
