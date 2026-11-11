'use client';

import { useCallback, useEffect, useRef, useState, type JSX } from 'react';

import { RunProgressBar, RunStoppedAt } from '@/components/runs/RunProgress';
import { PageHeader } from '@/components/shell/PageHeader';
import { Card } from '@/components/ui/Card';
import { useLocale } from '@/lib/prefs';
import { keepProgress, type ProgressReport, type RunProgress, type Stage } from '@/lib/progress/model';

import recording from './recorded-run.json';

/**
 * Every state of a run's progress bar (ADR-098), side by side, on reports made
 * by hand: each sample holds its own clock still, so it stays the state its
 * caption names for as long as the page is open. One runs on the page's clock,
 * as a row on the Runs page does. The last replays a real run: the reports the
 * media service wrote on customer zero's server (`recorded-run.json`), each
 * handed to the bar at the moment it was written.
 */

/** Two seconds before the preview's `loadedAt`: a report that has just arrived. */
const RECEIVED = '2026-10-23T08:14:58.000Z';
const AT = Date.parse(RECEIVED);
const held = (seconds: number) => (): number => AT + seconds * 1000;

const stage = (id: string, expected: number, state: Stage['state'], rest: Partial<Stage> = {}): Stage => ({ id, expected, state, ...rest });
const report = (seq: number, floor: number, stages: Stage[]): RunProgress => ({ seq, receivedAt: RECEIVED, floor, stages });

const TOOLS = stage('tools', 2, 'done', { elapsed: 1.2 });
const SPACE = stage('space', 1, 'done', { elapsed: 0.3 });
const DECODE = stage('decode', 8, 'pending');
const SAVE = stage('save', 1, 'pending');
const encode = (fraction: number, elapsed: number): Stage => stage('encode', 36, 'running', { fraction, elapsed });

const QUEUED = report(1, 0, [stage('tools', 2, 'pending'), stage('space', 1, 'pending'), stage('encode', 36, 'pending'), DECODE, SAVE]);
const ON_PLAN = report(9, 0.4075, [TOOLS, SPACE, encode(0.46, 17.1), DECODE, SAVE]);
const SLOW = report(9, 0.2875, [TOOLS, SPACE, encode(0.3, 30), DECODE, SAVE]);
const BLIND = report(14, 0.8125, [TOOLS, SPACE, stage('encode', 36, 'done', { elapsed: 35 }), stage('decode', 8, 'running', { elapsed: 3 }), SAVE]);
const NEARLY = report(19, 0.998, [TOOLS, SPACE, stage('encode', 36, 'done', { elapsed: 35 }), stage('decode', 8, 'done', { elapsed: 7 }), stage('save', 1, 'running', { fraction: 0.9, elapsed: 0.9 })]);
const FAILED = report(6, 0.2875, [TOOLS, SPACE, stage('encode', 36, 'failed', { fraction: 0.3, elapsed: 11 }), DECODE, SAVE]);

type Sample = { id: string; progress: RunProgress; clock?: () => number; stopped?: boolean };

/** The recorded reports as the control plane would have kept them, each stamped with the moment it arrived. */
const RECORDED: RunProgress[] = (() => {
  const kept: RunProgress[] = [];
  let previous: RunProgress | null = null;
  for (const entry of recording.reports) {
    // our own recording, written by the service's event log: its stages are the contract's
    const said = { seq: entry.seq, stages: entry.stages } as unknown as ProgressReport;
    previous = keepProgress(previous, said, new Date(AT + entry.at).toISOString());
    kept.push(previous);
  }
  return kept;
})();
const REPLAY_REST_MS = 4_000;
const REPLAY_MS = recording.seconds * 1000 + REPLAY_REST_MS;
const REPLAY_STEP_MS = 200;

function recorded(index: number): RunProgress {
  const found = RECORDED[index];
  if (!found) throw new Error('the recording holds no report');
  return found;
}

/** A real run, replayed: the bar is given each report when it was written, rests at the end, and starts again. */
function Replay({ name }: { name: string }): JSX.Element {
  const [turn, setTurn] = useState(0);
  const [index, setIndex] = useState(0);
  const began = useRef(0);
  useEffect(() => {
    began.current = performance.now();
    const timer = setInterval(() => {
      const elapsed = performance.now() - began.current;
      if (elapsed >= REPLAY_MS) {
        began.current = performance.now();
        setIndex(0);
        setTurn((n) => n + 1); // a new bar: one that has shown the whole run never goes back to empty
        return;
      }
      setIndex(recording.reports.reduce((latest, entry, i) => (entry.at <= elapsed ? i : latest), 0));
    }, REPLAY_STEP_MS);
    return () => clearInterval(timer);
  }, []);
  const clock = useCallback((): number => AT + (began.current ? performance.now() - began.current : 0), []);
  return <RunProgressBar key={turn} progress={recorded(index)} name={name} clock={clock} />;
}

const SAMPLES: Sample[] = [
  { id: 'queued', progress: QUEUED, clock: held(20) },
  { id: 'arrived', progress: ON_PLAN, clock: held(0) },
  { id: 'moved', progress: ON_PLAN, clock: held(12) },
  { id: 'slow', progress: SLOW, clock: held(6) },
  { id: 'blind', progress: BLIND, clock: held(2) },
  { id: 'nearly', progress: NEARLY, clock: held(1) },
  { id: 'quiet', progress: ON_PLAN, clock: held(45) },
  { id: 'failed', progress: FAILED, stopped: true },
  { id: 'live', progress: ON_PLAN },
];

type Words = { title: string; lede: string; run: string; captions: Record<string, string> };

const WORDS: Record<'en' | 'ar', Words> = {
  en: {
    title: 'Run progress',
    lede: 'Every state of the bar a running workflow shows. Each sample holds its clock still; the last one runs.',
    run: 'Server check',
    captions: {
      queued: 'Before the first stage starts',
      arrived: 'The moment a report arrives',
      moved: 'Twelve seconds after the last report: as far as the bar moves on its own',
      slow: 'A stage taking nearly three times its expected time',
      blind: 'A stage that cannot measure itself, drawn by its time',
      nearly: 'The last stage, nearly done',
      quiet: 'No report for 45 seconds',
      failed: 'A run that stopped in a stage',
      live: 'On the page’s clock: moves for twelve seconds, quiet after thirty',
      replay: 'A real run on customer zero, replayed as it was reported; it starts again at its end',
    },
  },
  ar: {
    title: 'تقدّم التشغيل',
    lede: 'كل حالات الشريط الذي يعرضه مسار يعمل. كل عيّنة ساعتها ثابتة، والأخيرة تتحرك.',
    run: 'فحص الخادم',
    captions: {
      queued: 'قبل أن تبدأ المرحلة الأولى',
      arrived: 'لحظة وصول تقرير',
      moved: 'بعد اثنتي عشرة ثانية من آخر تقرير: أقصى ما يتحركه الشريط وحده',
      slow: 'مرحلة تأخذ نحو ثلاثة أضعاف وقتها المتوقع',
      blind: 'مرحلة لا تقيس نفسها، تُرسم بوقتها',
      nearly: 'المرحلة الأخيرة، على وشك الانتهاء',
      quiet: 'لا تقرير منذ 45 ثانية',
      failed: 'تشغيل توقّف داخل مرحلة',
      live: 'على ساعة الصفحة: يتحرك اثنتي عشرة ثانية، ويسكت بعد ثلاثين',
      replay: 'تشغيل حقيقي على العميل صفر، يُعاد كما بُلّغ به، ويبدأ من جديد عند نهايته',
    },
  },
};

export function ProgressPreview(): JSX.Element {
  const words = WORDS[useLocale()];
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={words.title} lede={words.lede} />
      <div className="grid gap-3 lg:grid-cols-2">
        {SAMPLES.map((sample) => (
          <Card key={sample.id}>
            <p className="text-body font-medium text-ink-900">{words.captions[sample.id]}</p>
            {sample.stopped ? (
              <RunStoppedAt progress={sample.progress} />
            ) : (
              <RunProgressBar progress={sample.progress} name={`${words.run} · ${words.captions[sample.id]}`} clock={sample.clock} />
            )}
          </Card>
        ))}
        <Card>
          <p className="text-body font-medium text-ink-900">{words.captions.replay}</p>
          <div data-replay>
            <Replay name={`${words.run} · ${words.captions.replay}`} />
          </div>
        </Card>
      </div>
    </div>
  );
}
