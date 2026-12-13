import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isNamedStage } from '@/lib/progress/words';

import { RUN_KEY_CREDENTIAL_ID, RUN_WORKFLOW_NAME } from './engine';
import document from './n8n-workflow.json';

/**
 * Long to Shorts as n8n runs it (ADR-115, ADR-163): one workflow that holds the template's three doors and
 * conducts every stage of a clips run, each stage a call, a wait and a decision, while the media service beside
 * the engine does the heavy work. These tests hold the rules a later edit would break without noticing: no node
 * that runs code or commands, no secret typed into a node, no address but the media service's, the stages in
 * the order the service plans them, and every way out of a run leading to how it ended.
 */

type Node = (typeof document.nodes)[number];
type Link = { readonly node: string };
const nodes: readonly Node[] = document.nodes;
const working = nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote');
const byName = (name: string): Node => {
  const node = nodes.find((n) => n.name === name);
  if (!node) throw new Error(`no node named ${name}`);
  return node;
};
const param = (node: Node, key: string): unknown => (node.parameters as Record<string, unknown>)[key];
const outputs = (name: string): readonly (readonly Link[])[] =>
  (document.connections as Record<string, { main: Link[][] } | undefined>)[name]?.main ?? [];
const next = (name: string, output = 0): string | undefined => outputs(name)[output]?.[0]?.node;
const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');

/** Every node kind the workflow may use. A node that runs code, a command or a query is not one of them. */
const ALLOWED = ['webhook', 'httpRequest', 'respondToWebhook', 'wait', 'if', 'switch', 'noOp', 'stopAndError', 'errorTrigger', 'stickyNote'].map(
  (kind) => `n8n-nodes-base.${kind}`,
);
const DOORS = ['uwu/content-repost', 'uwu/content-repost/run', 'uwu/content-repost/clip'];
const ENDED = 'How did the run end?';

/** The clips run's stages as the media service plans them (`kinds/clips.py`), in order. */
function serviceStages(): string[] {
  const line = /^STAGES = \(([^)]*)\)$/m.exec(fromRepo('addons/media/uwu_media/kinds/clips.py'))?.[1] ?? '';
  return [...line.matchAll(/'([a-z-]+)'/g)].map((match) => match[1] ?? '');
}

/** The clips run as the workflow conducts it: from the kind switch, each stage's call, its wait, and its decision. */
function conducted(): { stage: string; ask: Node; wait: Node; goOn: Node | null }[] {
  const stages: { stage: string; ask: Node; wait: Node; goOn: Node | null }[] = [];
  let at = next('Which kind of run?', 0);
  while (at && at !== ENDED) {
    const ask = byName(at);
    const wait = byName(next(ask.name) ?? '');
    const stage = String((param(wait, 'options') as { webhookSuffix?: string }).webhookSuffix);
    const after = next(wait.name);
    const goOn = after && after !== ENDED ? byName(after) : null;
    stages.push({ stage, ask, wait, goOn });
    at = goOn ? next(goOn.name, 0) : after;
  }
  return stages;
}

describe('the Long to Shorts workflow for n8n', () => {
  it('is one workflow, named as the dashboard names it, and runs no code and no command', () => {
    expect(document.name).toBe(RUN_WORKFLOW_NAME);
    expect(nodes.map((n) => n.type).filter((type) => !ALLOWED.includes(type))).toEqual([]);
    expect(new Set(nodes.map((n) => n.name)).size).toBe(nodes.length);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  });

  it('holds the template’s three doors, each opened only with the run key, with a token that expires', () => {
    const doors = working.filter((n) => n.type === 'n8n-nodes-base.webhook');
    expect(doors.map((n) => param(n, 'path'))).toEqual(DOORS);
    for (const door of doors) {
      expect(door.parameters).toMatchObject({ httpMethod: 'POST', authentication: 'jwtAuth', responseMode: 'responseNode' });
      expect((door as { credentials?: unknown }).credentials).toEqual({ jwtAuth: { id: RUN_KEY_CREDENTIAL_ID, name: 'UwU run key' } });
    }
  });

  it('never has a key sent to it: every door and every wait checks a token signed with a stored key', () => {
    // measured on customer zero's n8n (2026-11-11): a header key was in its database in clear, for every run it kept
    const waits = working.filter((n) => n.type === 'n8n-nodes-base.wait');
    expect(waits.length).toBeGreaterThan(0);
    for (const wait of waits) {
      expect(wait.parameters).toMatchObject({ resume: 'webhook', httpMethod: 'POST', incomingAuthentication: 'jwtAuth', responseMode: 'onReceived', limitWaitTime: true });
      expect((wait as { credentials?: unknown }).credentials).toEqual({ jwtAuth: { id: 'uwuResumeKey0001', name: 'UwU resume key' } });
    }
    // the service makes the token it wakes a run with
    expect(fromRepo('addons/media/uwu_media/engine.py')).toContain('bearer(key, RESUME_PURPOSE)');
  });

  it('calls only the media service on the engine’s own network, through the stored media key', () => {
    const calls = working.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
    for (const call of calls) {
      expect(String(param(call, 'url'))).toMatch(/^=?http:\/\/uwu-media:8080\/v1\//);
      expect(call.parameters).toMatchObject({ authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' });
      expect((call as { credentials?: unknown }).credentials).toEqual({ httpHeaderAuth: { id: 'uwuMediaKey00001', name: 'UwU media key' } });
    }
    // the same name and port the add-on's compose file gives the service
    expect(fromRepo('addons/media/compose.yaml')).toContain('aliases: [uwu-media]');
    expect(fromRepo('addons/media/uwu_media/settings.py')).toContain('DEFAULT_PORT = 8080');
  });

  it('types no secret into a node: every key is a stored credential, and no header is set by hand', () => {
    expect(JSON.stringify(working.map((n) => n.parameters))).not.toMatch(/headerParameters|sendHeaders|x-uwu-|apiKey|password|secret|token/i);
    const credentialed = working.filter((n) => 'credentials' in n).map((n) => n.type);
    expect(new Set(credentialed)).toEqual(new Set(['n8n-nodes-base.webhook', 'n8n-nodes-base.httpRequest', 'n8n-nodes-base.wait']));
    expect(working.filter((n) => n.type === 'n8n-nodes-base.httpRequest' && !('credentials' in n))).toEqual([]);
  });

  it('opens a run with exactly what the service reads, stepped when it is a clips run', () => {
    const body = String(param(byName('Open the run'), 'jsonBody'));
    for (const member of ['kind: $json.body.kind', 'id: $execution.id', 'workflowId: $workflow.id', 'workflowName: $workflow.name',
      'resumeUrl: $execution.resumeUrl', 'input: $json.body.input ?? {}', "stepped: $json.body.kind === 'clips'"]) {
      expect(body).toContain(member);
    }
    const service = fromRepo('addons/media/uwu_media/runs.py');
    for (const read of ["about.get('id')", "about.get('workflowId')", "about.get('workflowName')", "about.get('resumeUrl')", "body.get('kind')",
      "body.get('input')", "body.get('stepped', False)"]) {
      expect(service).toContain(read);
    }
  });

  it('answers the start door with the run’s id, or with the service’s refusal, and fails a refused run where the owner reads it', () => {
    expect(next('Did the service take it?', 0)).toBe('Answer: run started');
    expect(next('Did the service take it?', 1)).toBe('Answer: run refused');
    expect(String(param(byName('Answer: run started'), 'responseBody'))).toContain('runId: $execution.id');
    expect(next('Answer: run refused')).toBe('Refused');
    expect(byName('Refused').type).toBe('n8n-nodes-base.stopAndError');
    // the service's own answer, kept whole: a refusal is not thrown before the dashboard hears it
    expect(byName('Open the run').parameters).toMatchObject({ options: { response: { response: { fullResponse: true, neverError: true } } } });
  });

  it('conducts a clips run through every stage the service plans, in its order, each asked for at its own wait', () => {
    const stages = conducted();
    expect(stages.map((s) => s.stage)).toEqual(serviceStages());
    expect(serviceStages()).toHaveLength(8);
    for (const { stage, ask } of stages) {
      expect(ask.type).toBe('n8n-nodes-base.httpRequest');
      expect(ask.parameters).toMatchObject({ method: 'POST', url: `=http://uwu-media:8080/v1/runs/{{ $execution.id }}/steps/${stage}` });
      expect(String(param(ask, 'jsonBody'))).toContain('resumeUrl: $execution.resumeUrl');
    }
    // the stage names are the ones both sides read, and plain enough to be a path's last segment
    const listed: Record<string, string[]> = JSON.parse(fromRepo('addons/media/stages.json'));
    expect(listed.clips).toEqual(serviceStages());
    expect(fromRepo('addons/media/uwu_media/api.py')).toContain("STEP_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/steps/([a-z][a-z0-9-]{0,31})')");
  });

  it('goes on only when a stage says it is done, and takes every other answer, or none, to how the run ended', () => {
    const stages = conducted();
    for (const { goOn } of stages.slice(0, -1)) {
      expect(goOn).not.toBeNull();
      const condition = (param(goOn as Node, 'conditions') as { conditions: { leftValue: string; rightValue: string }[] }).conditions[0];
      expect(condition).toMatchObject({ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'done' });
      expect(next((goOn as Node).name, 1)).toBe(ENDED);
    }
    const last = stages.at(-1);
    expect(last?.goOn).toBeNull();
    expect(next(last?.wait.name ?? '')).toBe(ENDED);
    // what a stage's wait is woken with (`runs.py`): done, or the run's end
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("'outcome': 'done', 'ended': False");
  });

  it('works a burn of hook lines and the server check in one piece, woken once at their own wait', () => {
    expect(next('Which kind of run?', 1)).toBe('Wait for the burn');
    expect(next('Which kind of run?', 2)).toBe('Wait for the check');
    for (const name of ['Wait for the burn', 'Wait for the check']) {
      expect(param(byName(name), 'options')).toEqual({});
      expect(next(name)).toBe(ENDED);
    }
  });

  it('ends as failed unless the service said the run succeeded, including when nothing came back', () => {
    const condition = (param(byName(ENDED), 'conditions') as { conditions: { leftValue: string; rightValue: string }[] }).conditions[0];
    expect(condition).toMatchObject({ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'succeeded' });
    expect(next(ENDED, 0)).toBe('Done');
    expect(next(ENDED, 1)).toBe('Fail the run');
    expect(byName('Fail the run').type).toBe('n8n-nodes-base.stopAndError');
  });

  it('lets the run go when anything in it fails, so the next run is not held behind it', () => {
    expect(byName('When this workflow fails').type).toBe('n8n-nodes-base.errorTrigger');
    const release = byName(next('When this workflow fails') ?? '');
    expect(release.parameters).toMatchObject({ method: 'POST', options: { response: { response: { neverError: true } } } });
    expect(String(param(release, 'url'))).toMatch(/\/v1\/runs\/\{\{ .*\$json\.execution\?\.id.* \}\}\/abandon$/);
    // n8n runs a workflow holding an Error Trigger as its own error workflow only while none is named in its settings
    expect(document.settings).not.toHaveProperty('errorWorkflow');
  });

  it('answers where a run is and hands over one clip, as the service answers', () => {
    expect(next('Run asked about')).toBe('Read the run');
    expect(next('Read the run')).toBe('Answer with the run');
    expect(next('Clip asked for')).toBe('Read the clip');
    expect(next('Is the clip there?', 0)).toBe('Answer with the clip');
    expect(next('Is the clip there?', 1)).toBe('Answer: no clip');
    expect(byName('Answer with the clip').parameters).toMatchObject({ respondWith: 'binary' });
    for (const name of ['Read the run', 'Read the clip']) {
      const asked = String(param(byName(name), 'url')).match(/\{\{.*?\}\}/g) ?? [];
      expect(asked.every((value) => value.includes('encodeURIComponent(String($json.body.'))).toBe(true);
    }
  });

  it('never fails on a question: a service that does not answer is told to the dashboard, and only a run’s failure is kept', () => {
    // n8n keeps a failed execution and runs the error trigger for it; two doors asked every few seconds would flood both
    for (const name of ['Read the run', 'Read the clip']) {
      expect((byName(name) as { onError?: string }).onError).toBe('continueRegularOutput');
    }
    expect(param(byName('Answer with the run'), 'options')).toEqual({ responseCode: '={{ $json.statusCode ?? 503 }}' });
    const noClip = byName('Answer: no clip');
    expect(param(noClip, 'options')).toEqual({ responseCode: '={{ $json.error ? 503 : 404 }}' });
    expect(String(param(noClip, 'responseBody'))).toContain("$json.error ? 'unavailable' : 'not-found'");
    // a run's own steps fail the execution, so it is kept to read and the run is let go
    const stepsAndStart = working.filter((n) => n.type === 'n8n-nodes-base.httpRequest' && !['Read the run', 'Read the clip'].includes(n.name));
    expect(stepsAndStart.filter((n) => 'onError' in n)).toEqual([]);
  });

  it('connects every working node, from one of its doors or its error trigger', () => {
    const targets = Object.values(document.connections).flatMap((out) => out.main.flat().map((link) => link.node));
    const names = working.map((n) => n.name);
    expect(targets.filter((name) => !names.includes(name))).toEqual([]);
    const starts = working.filter((n) => n.type === 'n8n-nodes-base.webhook' || n.type === 'n8n-nodes-base.errorTrigger').map((n) => n.name);
    expect(names.filter((name) => !starts.includes(name) && !targets.includes(name))).toEqual([]);
  });

  it('opens with a note that says what it does, for whoever opens it in n8n', () => {
    const notes = nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote');
    expect(String(param(notes[0] as Node, 'content'))).toMatch(/^## Long to Shorts\n/);
  });

  it('keeps a run that failed to read, and nothing of one that succeeded', () => {
    expect(document.settings).toEqual({
      executionOrder: 'v1',
      saveDataSuccessExecution: 'none',
      saveDataErrorExecution: 'all',
      saveManualExecutions: false,
      saveExecutionProgress: false,
    });
  });

  it('is shaped for the engine’s API: a name, nodes, connections and settings, and nothing else', () => {
    expect(Object.keys(document).sort()).toEqual(['connections', 'name', 'nodes', 'settings']);
  });
});

describe('the stages the media service may report', () => {
  it('all have a name on the page, in the list both sides read', () => {
    const listed: Record<string, string[]> = JSON.parse(fromRepo('addons/media/stages.json'));
    const unnamed = Object.values(listed).flat().filter((stage) => !isNamedStage(stage));
    expect(unnamed).toEqual([]);
    expect(Object.keys(listed)).toContain('check');
  });
});
