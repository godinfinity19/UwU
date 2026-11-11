import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isNamedStage } from '@/lib/progress/words';

import document from './n8n-workflow.json';

/**
 * The content-repost workflow as n8n runs it (ADR-098): thin, with nothing in
 * it but a trigger, one call, a wait and an end. These tests hold the rules a
 * later edit would break without noticing: no node that runs code or commands,
 * no secret typed into a node, no address but the media service's, and the
 * request body the service reads.
 */

type Node = (typeof document.nodes)[number];
const nodes: readonly Node[] = document.nodes;
const byName = (name: string): Node => {
  const node = nodes.find((n) => n.name === name);
  if (!node) throw new Error(`no node named ${name}`);
  return node;
};
const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');

/** Every node kind the workflow may use. A node that runs code, a command or a query is not one of them. */
const ALLOWED = ['webhook', 'httpRequest', 'respondToWebhook', 'wait', 'if', 'noOp', 'stopAndError'].map((kind) => `n8n-nodes-base.${kind}`);

describe('the content-repost workflow for n8n', () => {
  it('is only a trigger, one call, a wait and an end: no node runs code or commands', () => {
    expect(nodes.map((n) => n.type).filter((type) => !ALLOWED.includes(type))).toEqual([]);
    expect(nodes).toHaveLength(7);
  });

  it('is started only by a request that proves it holds the run key, with a token that expires', () => {
    const trigger = byName('Run requested');
    expect(trigger.parameters).toMatchObject({ httpMethod: 'POST', authentication: 'jwtAuth', responseMode: 'responseNode' });
    expect(trigger.credentials).toEqual({ jwtAuth: { id: 'uwuRunKey0000001', name: 'UwU run key' } });
  });

  it('never has a key sent to it: the engine stores the headers of what starts and wakes a run', () => {
    // measured on customer zero's n8n (2026-11-11): a header key was in its database in clear, for every run it kept
    const doors = nodes.filter((n) => n.type === 'n8n-nodes-base.webhook' || n.type === 'n8n-nodes-base.wait');
    const ways = doors.map((n) => (n.parameters as { authentication?: string; incomingAuthentication?: string }).authentication ?? (n.parameters as { incomingAuthentication?: string }).incomingAuthentication);
    expect(ways).toEqual(['jwtAuth', 'jwtAuth']);
    expect(doors.flatMap((n) => Object.keys((n as { credentials?: object }).credentials ?? {}))).toEqual(['jwtAuth', 'jwtAuth']);
    // the service makes the token it wakes a run with
    expect(fromRepo('addons/media/uwu_media/engine.py')).toContain('bearer(key, RESUME_PURPOSE)');
  });

  it('calls one address, the media service on the engine’s own network, with a stored credential', () => {
    const calls = nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.parameters).toMatchObject({ method: 'POST', url: 'http://uwu-media:8080/v1/runs', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' });
    expect(calls[0]?.credentials).toEqual({ httpHeaderAuth: { id: 'uwuMediaKey00001', name: 'UwU media key' } });
    // the same name and port the add-on's compose file gives the service
    const compose = fromRepo('addons/media/compose.yaml');
    expect(compose).toContain('aliases: [uwu-media]');
    expect(fromRepo('addons/media/uwu_media/settings.py')).toContain('DEFAULT_PORT = 8080');
  });

  it('sends the service exactly what it reads: the kind, the run and what was asked', () => {
    const body = String((byName('Start the run').parameters as { jsonBody?: string }).jsonBody);
    for (const member of ['kind: $json.body.kind', 'id: $execution.id', 'workflowId: $workflow.id', 'workflowName: $workflow.name', 'resumeUrl: $execution.resumeUrl', 'input: $json.body.input ?? {}']) {
      expect(body).toContain(member);
    }
    const service = fromRepo('addons/media/uwu_media/runs.py');
    for (const read of ["about.get('id')", "about.get('workflowId')", "about.get('workflowName')", "about.get('resumeUrl')", "body.get('kind')", "body.get('input')"]) {
      expect(service).toContain(read);
    }
  });

  it('types no secret into a node: every key is a stored credential, and no header is set by hand', () => {
    const text = JSON.stringify(nodes.map((n) => n.parameters));
    expect(text).not.toMatch(/headerParameters|sendHeaders|x-uwu-|apiKey|password|secret|token/i);
    const credentialed = nodes.filter((n) => 'credentials' in n).map((n) => n.name);
    expect(credentialed).toEqual(['Run requested', 'Start the run', 'Wait for the run to end']);
  });

  it('waits to be woken by the service, and not for ever', () => {
    const wait = byName('Wait for the run to end');
    expect(wait.parameters).toMatchObject({ resume: 'webhook', httpMethod: 'POST', incomingAuthentication: 'jwtAuth', limitWaitTime: true, resumeAmount: 3, resumeUnit: 'hours' });
    expect((wait as { credentials?: object }).credentials).toEqual({ jwtAuth: { id: 'uwuResumeKey0001', name: 'UwU resume key' } });
  });

  it('ends as failed unless the service said the run succeeded, including when nothing came back', () => {
    const condition = (byName('Did it succeed?').parameters as { conditions: { conditions: { leftValue: string; rightValue: string }[] } }).conditions.conditions[0];
    expect(condition).toMatchObject({ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'succeeded' });
    const [yes, no] = document.connections['Did it succeed?'].main;
    expect(yes?.[0]?.node).toBe('Done');
    expect(no?.[0]?.node).toBe('Fail the run');
    expect(byName('Fail the run').type).toBe('n8n-nodes-base.stopAndError');
  });

  it('connects every node, in one line from the trigger', () => {
    const targets = Object.values(document.connections).flatMap((out) => out.main.flat().map((link) => link.node));
    const names = nodes.map((n) => n.name);
    expect(targets.filter((name) => !names.includes(name))).toEqual([]);
    expect(names.filter((name) => name !== 'Run requested' && !targets.includes(name))).toEqual([]);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  });

  it('keeps no data of a run that succeeded', () => {
    expect(document.settings).toMatchObject({ saveDataSuccessExecution: 'none', saveExecutionProgress: false, saveManualExecutions: false });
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
