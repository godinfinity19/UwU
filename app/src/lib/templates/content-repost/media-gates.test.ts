import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import document from './n8n-workflow.json';

/**
 * How long the media service waits at a gate, against the longest the workflow may take to reach it. Between two
 * stages the workflow hears an owner's chunks, writes hooks or paints thumbnails, each a request with a limit of its
 * own; a gate shorter than those limits together lets a run go as `abandoned` while its workflow is still at work.
 * The two numbers live in two places, the service's source and the workflow document, and nothing else holds them
 * together.
 */

type Node = (typeof document.nodes)[number];
const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');
const nodeNamed = (name: string): Node => {
  const node = document.nodes.find((n) => n.name === name);
  if (!node) throw new Error(`no node named ${name}`);
  return node;
};
const next = (name: string): string | undefined =>
  (document.connections as Record<string, { main: { node: string }[][] } | undefined>)[name]?.main[0]?.[0]?.node;

/** A number a Python module sets at its top, by its name. */
function constant(path: string, name: string): number {
  const said = new RegExp(`^${name} = ([\\d.]+)$`, 'm').exec(fromRepo(path))?.[1];
  if (!said) throw new Error(`${path} sets no ${name}`);
  return Number(said);
}

/** The longest a request node may take, in seconds: every try to its own limit, and the pauses between them. */
function longestSeconds(name: string): number {
  const node = nodeNamed(name) as Node & { retryOnFail?: boolean; maxTries?: number; waitBetweenTries?: number };
  const { timeout, batching } = (node.parameters as { options?: { timeout?: number; batching?: unknown } }).options ?? {};
  if (!timeout) throw new Error(`${name} has no limit of its own`);
  // a node asks for all its items at once, so one limit covers them all; sent in batches they would add up
  if (batching) throw new Error(`${name} asks in batches: count them here`);
  // n8n's own numbers for a node that is tried again and names neither
  const tries = node.retryOnFail ? node.maxTries ?? 3 : 1;
  return (tries * timeout + (tries - 1) * (node.waitBetweenTries ?? 1000)) / 1000;
}

/** Every request from the node after `from` up to and with `ask`, the call the gate waits for. */
function requestsUpTo(from: string, ask: string): string[] {
  const requests: string[] = [];
  for (let at = next(from), steps = 0; at; at = next(at), steps += 1) {
    if (steps > document.nodes.length) throw new Error(`${from} never leads to ${ask}`);
    if (nodeNamed(at).type === 'n8n-nodes-base.httpRequest') requests.push(at);
    if (at === ask) return requests;
  }
  throw new Error(`${from} never leads to ${ask}`);
}

const longest = (requests: readonly string[]): number => requests.reduce((sum, name) => sum + longestSeconds(name), 0);

const RUNS = 'addons/media/uwu_media/runs.py';
const CLIPS = 'addons/media/uwu_media/kinds/clips.py';
const gate = constant(RUNS, 'GATE_SECONDS');
const longGate = gate * constant(CLIPS, 'LONG_GATES');

/** The lanes the workflow walks between two stages, each from its last decision to the ask the next gate waits for. */
const HEARING = { from: 'Chunks to hear', ask: 'Choose the moments', requests: ['Hear the chunk', 'Choose the moments'] };
const THUMBNAILS = {
  from: 'Thumbnails asked for?',
  ask: 'Keep the clips',
  requests: ['Design the idea', 'Paint the scene', 'Keep the clips'],
};
const HOOKS = { from: 'Hooks asked for?', ask: 'Find the presenter', requests: ['Write the hook', 'Find the presenter'] };

describe('the media service’s gates and the workflow’s own limits', () => {
  it.each([HEARING, THUMBNAILS, HOOKS])('counts every request between $from and $ask', ({ from, ask, requests }) => {
    expect(requestsUpTo(from, ask)).toEqual(requests);
  });

  // the hearing fits an ordinary gate since n8n stopped asking it three times (W-306); the pick keeps the long one
  // for an engine whose workflow is still the one before
  it('waits long enough for an owner’s chunks to be heard', () => {
    expect(gate).toBeGreaterThanOrEqual(longest(HEARING.requests));
    expect(longGate).toBeGreaterThanOrEqual(longest(HEARING.requests));
  });

  it('waits long enough for the thumbnails to be designed and painted', () => {
    expect(longest(THUMBNAILS.requests)).toBeGreaterThan(gate);
    expect(longGate).toBeGreaterThanOrEqual(longest(THUMBNAILS.requests));
  });

  it('leaves the hook lane, which is shorter, to the ordinary gate', () => {
    expect(gate).toBeGreaterThanOrEqual(longest(HOOKS.requests));
  });

  it('gives the long gate to the stage each of the two lanes leads to', () => {
    const suffix = (ask: string) => (nodeNamed(next(ask) ?? '').parameters as { options?: { webhookSuffix?: string } }).options?.webhookSuffix;
    expect([suffix(HEARING.ask), suffix(THUMBNAILS.ask)]).toEqual(['pick', 'store']);
    const service = fromRepo(CLIPS);
    expect(service).toMatch(/work\.stage\('pick', .*gates=LONG_GATES if owner is not None else 1\)/);
    expect(service).toContain("work.stage('store', gates=LONG_GATES)");
  });
});
