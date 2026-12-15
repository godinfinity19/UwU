import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import document from './n8n-files-workflow.json';
import runWorkflow from './n8n-workflow.json';

/**
 * The old second content-repost workflow: the control plane's two questions about a run, answered by the engine
 * from the media service beside it (where a run is, and one of its clips). Since ADR-163 the one Long to Shorts
 * workflow holds both doors and nothing installs this document: it is kept, as the engine that still runs it
 * (the reviewer's) has it, until the owner says it may be deleted. These tests hold that it stays the same narrow
 * way in while it is kept.
 */

type Node = (typeof document.nodes)[number];
const nodes: readonly Node[] = document.nodes;
const byName = (name: string): Node => {
  const node = nodes.find((n) => n.name === name);
  if (!node) throw new Error(`no node named ${name}`);
  return node;
};
const fromRepo = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8');
const ALLOWED = ['webhook', 'httpRequest', 'respondToWebhook', 'if'].map((kind) => `n8n-nodes-base.${kind}`);
const param = (node: Node, key: string): unknown => (node.parameters as Record<string, unknown>)[key];

describe('the content-repost runs-and-clips workflow for n8n', () => {
  it('runs no code and no command: two doors, two reads, and their answers', () => {
    expect(nodes.map((n) => n.type).filter((type) => !ALLOWED.includes(type))).toEqual([]);
    expect(nodes.filter((n) => n.type === 'n8n-nodes-base.webhook').map((n) => param(n, 'path'))).toEqual([
      'uwu/content-repost/run',
      'uwu/content-repost/clip',
    ]);
  });

  it('opens each door only to a token signed with the run key, the same as a run is started with', () => {
    const start = runWorkflow.nodes.find((n) => n.name === 'Run requested');
    for (const door of nodes.filter((n) => n.type === 'n8n-nodes-base.webhook')) {
      expect(door.parameters).toMatchObject({ httpMethod: 'POST', authentication: 'jwtAuth', responseMode: 'responseNode' });
      expect(door.credentials).toEqual(start?.credentials);
    }
  });

  it('reads only from the media service, through the stored media key, with what it was asked made safe for a path', () => {
    const reads = nodes.filter((n) => n.type === 'n8n-nodes-base.httpRequest');
    expect(reads.map((n) => String(param(n, 'url')).replace(/\{\{.*?\}\}/g, '…'))).toEqual([
      '=http://uwu-media:8080/v1/runs/…',
      '=http://uwu-media:8080/v1/files/…/…',
    ]);
    for (const read of reads) {
      expect(read.parameters).toMatchObject({ method: 'GET', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' });
      expect(read.credentials).toEqual({ httpHeaderAuth: { id: 'uwuMediaKey00001', name: 'UwU media key' } });
      const asked = String(param(read, 'url')).match(/\{\{.*?\}\}/g) ?? [];
      expect(asked.every((value) => value.includes('encodeURIComponent(String($json.body.'))).toBe(true);
    }
    expect(fromRepo('addons/media/uwu_media/api.py')).toContain("FILE_PATH = re.compile(r'^/v1/files/");
  });

  it('answers a clip only when the service found it, and a plain not-found otherwise', () => {
    const [found, missing] = document.connections['Is the clip there?'].main;
    expect(found?.[0]?.node).toBe('Answer with the clip');
    expect(missing?.[0]?.node).toBe('Answer not found');
    expect(byName('Answer with the clip').parameters).toMatchObject({ respondWith: 'binary' });
    expect(byName('Answer not found').parameters).toMatchObject({ respondWith: 'json', options: { responseCode: 404 } });
  });

  it('types no secret into a node and keeps nothing it answered, not even when it fails', () => {
    expect(JSON.stringify(nodes.map((n) => n.parameters))).not.toMatch(/headerParameters|sendHeaders|x-uwu-|apiKey|password|secret|token/i);
    expect(document.settings).toMatchObject({ saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none', saveExecutionProgress: false, saveManualExecutions: false });
  });

  it('connects every node to one of its two doors', () => {
    const targets = Object.values(document.connections).flatMap((out) => out.main.flat().map((link) => link.node));
    const doors = ['Run asked about', 'Clip asked for'];
    expect(nodes.map((n) => n.name).filter((name) => !doors.includes(name) && !targets.includes(name))).toEqual([]);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  });

  it('is shaped for the engine’s API: a name, nodes, connections and settings, and nothing else', () => {
    expect(Object.keys(document).sort()).toEqual(['connections', 'name', 'nodes', 'settings']);
  });
});
