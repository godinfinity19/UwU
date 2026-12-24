import { z } from 'zod';

import { passOfCopy, type RunPass } from '@/lib/products/access';
import type { Limit } from '@/lib/products/manifest';
import type { OpenArtifact } from '@/lib/products/profiles/install';
import type { Answer } from '@/lib/vault-functions/invoke';

import { nextDue, type Schedule } from './calendar';
import type { ReportDestination, ReportJournal } from './ports';
import { REPORT_SOURCE, type Party } from './release-source';
import { runDailyReport, type ReportOutcome } from './run';

/**
 * ── The daily report, as whichever build of it is installed ─────────────────
 *
 * The artifact says who does each step around the report, the company's side or the copy's own, and only that side is
 * asked. A step's side that is gone or refuses ends the run: the other one never stands in for it, so an install whose
 * management was revoked does not carry on as a copy, and a copy never comes to depend on the company.
 */

/** One party's part in a run. */
export interface Side {
  /** the day to report on now, or null when none is due */
  dayDue(): Promise<string | null>;
  /** the pass to run with, or null when there is none for this install any more */
  leave(): Promise<RunPass | null>;
  readonly journal: ReportJournal;
  readonly destination: ReportDestination;
}

export type Installed = { readonly artifact: OpenArtifact; readonly install: string; readonly settings: unknown; readonly rows: unknown };

export type Woken =
  | ReportOutcome
  | { readonly kind: 'not-due' }
  /** the side that gives leave to run gives none, or gives it for another release */
  | { readonly kind: 'no-leave' }
  /** the package holds no daily report this program can run */
  | { readonly kind: 'not-a-report' };

const party = z.enum(['company', 'copy']) satisfies z.ZodType<Party>;
const byParty = <Type extends string>(type: Type) => z.object({ type: z.literal(type), parameters: z.strictObject({ by: party }) });
const functionStep = z.object({ type: z.literal('report.function'), parameters: z.strictObject({ id: z.string(), version: z.number().int().positive() }) });
const plain = z.object({ type: z.enum(['report.compose', 'report.update']), parameters: z.strictObject({}) });
const documentSchema = z.object({
  nodes: z.array(z.discriminatedUnion('type', [byParty('report.wake'), byParty('report.leave'), byParty('report.deliver'), byParty('report.keep'), functionStep, plain])),
});
type ReportStep = z.output<typeof documentSchema>['nodes'][number];
/** The steps around the report, each done by one party. */
type Around = 'report.wake' | 'report.leave' | 'report.deliver' | 'report.keep';

function stepsOf({ pack }: OpenArtifact): readonly ReportStep[] {
  return documentSchema.safeParse(pack.files[REPORT_SOURCE.file]).data?.nodes ?? [];
}

/** Who does the one step of a type; undefined when the document has none, or more than one to choose from. */
function partyFor(steps: readonly ReportStep[], type: Around): Party | undefined {
  const [step, ...others] = steps.filter((one) => one.type === type);
  return step !== undefined && 'by' in step.parameters && others.length === 0 ? step.parameters.by : undefined;
}

/** Runs the report when one is due, each step by the side the artifact names. */
export async function wakeReport(installed: Installed, sides: { readonly [party in Party]: Side }, clock: () => number): Promise<Woken> {
  const { artifact, install, settings, rows } = installed;
  const steps = stepsOf(artifact);
  const [wake, leave, deliver, keep] = [partyFor(steps, 'report.wake'), partyFor(steps, 'report.leave'), partyFor(steps, 'report.deliver'), partyFor(steps, 'report.keep')];
  if (!wake || !leave || !deliver || !keep) return { kind: 'not-a-report' };

  const day = await sides[wake].dayDue();
  if (day === null) return { kind: 'not-due' };
  const pass = await sides[leave].leave();
  if (pass === null || pass.release.digest !== artifact.release.digest) return { kind: 'no-leave' };
  return runDailyReport({ pass, install, day, settings, rows }, { journal: sides[keep].journal, destination: sides[deliver].destination, clock });
}

export type OwnSide = Pick<Side, 'journal' | 'destination'> & {
  readonly artifact: OpenArtifact;
  readonly owner: string;
  readonly schedule: Schedule;
  /** the moment up to which every report due was made */
  readonly since: number;
  readonly clock: () => number;
};

/** The side a copy has by itself: the clock on its own server, its owner's pass, and the owner's own journal and connection. */
export function copySide({ artifact, owner, schedule, since, clock, journal, destination }: OwnSide): Side {
  return {
    async dayDue() {
      const due = nextDue(schedule, since);
      return due.at <= clock() ? due.day : null;
    },
    leave: async () => passOfCopy(artifact, owner),
    journal,
    destination,
  };
}

export type FunctionAsk = { readonly fn: string; readonly requestId: string; readonly input: unknown };

export type FunctionAnswer =
  | { readonly kind: 'answered'; readonly output: unknown; readonly charged: number }
  /** it is not to be had here, and why: as the manifest says of a copy, or because it is switched off */
  | { readonly kind: 'unavailable'; readonly fn: string; readonly why: Limit['why'] | 'disabled' }
  | { readonly kind: 'refused'; readonly why: 'not-this-products' | Extract<Answer, { ok: false }>['why'] };

/**
 * Asks a function of the company, through the install's own connection to it or not at all (`vault` null). It is no
 * part of a run: the connection has its own right, which management neither gives nor takes away.
 */
export async function askFunction(
  artifact: OpenArtifact,
  { fn, requestId, input }: FunctionAsk,
  vault: ((body: unknown) => Promise<Answer>) | null,
): Promise<FunctionAnswer> {
  const step = stepsOf(artifact).find((one) => one.type === 'report.function' && one.parameters.id === fn);
  if (step?.type !== 'report.function') return { kind: 'refused', why: 'not-this-products' };
  if (vault === null) {
    const limit = artifact.release.manifest.limits.find(({ feature }) => feature === fn);
    return { kind: 'unavailable', fn, why: limit?.why ?? 'function-not-connected' };
  }
  const answer = await vault({ requestId, fn, version: step.parameters.version, input });
  if (answer.ok) return { kind: 'answered', output: answer.output, charged: answer.charged };
  return answer.why === 'disabled' ? { kind: 'unavailable', fn, why: 'disabled' } : { kind: 'refused', why: answer.why };
}
