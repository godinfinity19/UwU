import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { HOOK_CRAFT } from '@/lib/editor/briefs/clip-hook';
import { THUMBNAIL_IDEA_CRAFT, THUMBNAIL_PICTURE_CRAFT } from '@/lib/editor/briefs/thumbnail-craft';
import { isNamedStage } from '@/lib/progress/words';

import { RUN_KEY_CREDENTIAL_ID, RUN_WORKFLOW_NAME } from './engine';
import document from './n8n-workflow.json';

/**
 * Long to Shorts as n8n runs it (ADR-115, ADR-163): one workflow that holds the template's doors and
 * conducts every stage of a clips run, each stage a call, a wait and a decision, while the media service beside
 * the engine does the heavy work. These tests hold the rules a later edit would break without noticing: no node
 * that runs code or commands, no secret typed into a node, no address but the media service's, the stages in
 * the order the service plans them, every way out of a run stopping where the owner reads it, a ledger line in
 * plain numbers, and a canvas whose notes are read beside their nodes, never under them (BUG-54).
 */

type Node = (typeof document.nodes)[number];
type Link = { readonly node: string };
const nodes: readonly Node[] = document.nodes;
const working = nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote');
const notes = nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote');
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
const conditionsOf = (name: string): { leftValue: string; rightValue: unknown; operator: { type: string } }[] =>
  (param(byName(name), 'conditions') as { conditions: { leftValue: string; rightValue: unknown; operator: { type: string } }[] }).conditions;

/** Every node kind the workflow may use. A node that runs code, a command or a query is not one of them. */
const ALLOWED = ['webhook', 'httpRequest', 'respondToWebhook', 'wait', 'if', 'switch', 'set', 'noOp', 'stopAndError', 'errorTrigger', 'dataTable', 'stickyNote',
  'splitOut', 'filter', 'aggregate'].map(
  (kind) => `n8n-nodes-base.${kind}`,
);
/** The engine's own settings (ADR-165): the one node that sets values, and the stage its tries are for. */
const RECIPE = 'Recipe';
const ASKED_AGAIN = { stage: 'fetch-info', pause: 'Wait before asking again' };
const DOORS = ['uwu/content-repost', 'uwu/content-repost/run', 'uwu/content-repost/clip', 'uwu/content-repost/source', 'uwu/content-repost/source/state',
  'uwu/content-repost/cancel'];
const ENDED = 'How did the run end?';
/** What a box that stops the run says: a person's cancel by its name, else the service's own word, else that nothing came. */
const stoppedWords = (unanswered: string): string =>
  `={{ $json.body?.outcome === 'cancelled' ? 'Stopped at a person\\'s word' : ($json.body?.error ?? '${unanswered}') }}`;
const LEDGER_OPENED = 'Open the ledger';
const LINE_WRITERS = ["Write the run's line", "Write the failed run's line"];
/** The calls that only ask: none of them may fail the execution, or every poll of the dashboard could. */
const QUESTIONS = ['Read the run', 'Read the clip', 'Read the finished run', 'Read the failed run', 'Pass the stretch', 'Read what came in', 'Cancel the run'];
/** The hook lane's first node (ADR-166): it decides whether the lane runs. */
const HOOK_GATE = 'Hooks asked for?';
/** The hook lane, between the words and the presenter, in its order. */
const HOOK_LANE = [HOOK_GATE, 'Hook craft', 'Clips to hook', 'Clips still standing', 'Write the hook', 'Gather the hooks'];
/** The thumbnail lane's first node (ADR-167): it decides whether the lane runs. */
const THUMB_GATE = 'Thumbnails asked for?';
/** The thumbnail lane, between the checks and keeping the clips, in its order. */
const THUMB_LANE = [THUMB_GATE, 'Thumbnail craft', 'Clips to dress', 'Clips that passed', 'Design the idea', 'Ideas to paint',
  'Paint the scene', 'The words to set', 'Gather the thumbnails'];
/** The asks the media service makes of the model for the engine, so that no sound or picture passes through it. */
const ASKS = ['Write the hook', 'Design the idea', 'Paint the scene', 'Hear the chunk'];
/** The only nodes that hold a file's bytes: the doors an owner's file comes in by and a finished clip goes out by. */
const HOLDS_BYTES = ['Pass the stretch', 'Read the clip'];
/** Where a clips run goes after the ledger: its owner's file, or the link (ADR-173). */
const SOURCE_SWITCH = 'Where does the video come from?';
/** The owner's file lane before the moments are chosen, in its order: the file, its check, its sound, each chunk heard. */
const FILE_WAIT = { ask: 'Wait for the file', wait: 'File sent', goOn: 'Is the file whole?', stopped: 'Stopped at the file' };
/** The whole file's check (`receive`): its wait, its decision, its stop and the note above them. */
const FILE_CHECK = { wait: 'File checked', goOn: 'Go on after the file check?', stopped: 'Stopped at the file check', note: 'Note: the file checked' };
const HEAR_LANE = ['Chunks to hear', 'Hear the chunk', 'Gather the words'];
/**
 * Whether a run lends what the model hears and sees: the recipe asks for hooks or thumbnails, it is not a stories
 * run, and the request carried the pass. A stories run on its owner's file carries the pass only to hear the file:
 * its lines are burned after it.
 */
const LENDS = "($('Recipe').first().json.recipe.hooks === true || $('Recipe').first().json.recipe.thumbnails === true) && $('Run requested').first().json.body.input?.format !== 'stories' && typeof $('Run requested').first().json.body.model?.pass === 'string'";

/** The gateway the words stage asks for its captions' spelling (ADR-247): handed whenever the run was given the model, a story's run too. */
const SPELLS = "typeof $('Run requested').first().json.body.model?.pass === 'string' ? { url: $('Run requested').first().json.body.model.url, pass: $('Run requested').first().json.body.model.pass } : null";
/** The gates' third condition: a stories run passes by the hook and thumbnail lanes. */
const NOT_STORIES = { leftValue: "={{ $('Run requested').first().json.body.input?.format ?? '' }}", rightValue: 'stories', operator: { type: 'string', operation: 'notEquals' } };
/** How a node asks the service to ask the model, and what it sends it. */
const toService = { method: 'POST', url: '=http://uwu-media:8080/v1/runs/{{ $execution.id }}/ask', specifyBody: 'json', options: { timeout: 300000 } };
const askedBy = (name: string): string => String(param(byName(name), 'jsonBody'));
/** The model's gateway as the app holds it: what it reads of a request is read in these four. */
const gatewaySource = (): string => ['gateway', 'answer', 'lines', 'hook', 'thumbnail'].map((name) => fromRepo(`app/src/lib/engine-model/${name}.ts`)).join('\n');

/** The clips run's stages as the media service plans them (`kinds/clips.py`), in order. */
function serviceStages(): string[] {
  const line = /^STAGES = \(([^)]*)\)$/m.exec(fromRepo('addons/media/uwu_media/kinds/clips.py'))?.[1] ?? '';
  return [...line.matchAll(/'([a-z-]+)'/g)].map((match) => match[1] ?? '');
}

/** The clips run as the workflow conducts it: after the ledger opens, each stage's call, its wait, and its decision. */
function conducted(): { stage: string; ask: Node; wait: Node; goOn: Node | null }[] {
  const stages: { stage: string; ask: Node; wait: Node; goOn: Node | null }[] = [];
  let at = next(LEDGER_OPENED);
  // a run on its owner's file takes its own lane to the moments (its own tests walk it)
  if (at === SOURCE_SWITCH) at = next(SOURCE_SWITCH, 0);
  while (at && at !== ENDED) {
    const ask = byName(at);
    const wait = byName(next(ask.name) ?? '');
    const stage = String((param(wait, 'options') as { webhookSuffix?: string }).webhookSuffix);
    const after = next(wait.name);
    const goOn = after && after !== ENDED ? byName(after) : null;
    stages.push({ stage, ask, wait, goOn });
    at = goOn ? next(goOn.name, 0) : after;
    // the hook and thumbnail lanes run between two stages and are no stage: their own tests walk them
    if (at === HOOK_GATE) at = next(HOOK_GATE, 1);
    if (at === THUMB_GATE) at = next(THUMB_GATE, 1);
  }
  return stages;
}

/* ── the canvas, in its own units: a node is 100 square, and its name is written under it ── */

type Box = { left: number; top: number; right: number; bottom: number };
const at = (node: Node): [number, number] => [node.position[0] ?? 0, node.position[1] ?? 0];
/** Where a node and its name stand, with room for a name wider than the node. */
const footprint = (node: Node): Box => {
  const [x, y] = at(node);
  return { left: x - 40, top: y, right: x + 140, bottom: y + 150 };
};
const noteBox = (note: Node): Box => {
  const [x, y] = at(note);
  return { left: x, top: y, right: x + Number(param(note, 'width')), bottom: y + Number(param(note, 'height')) };
};
const holds = (outer: Box, inner: Box): boolean =>
  inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
const meet = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * How tall a note's words stand, generously. Measured on the owner's screen (2026-12-14): a body letter is about
 * 5.5 units wide and a line 19 tall, a heading line about 26. Counted here at 6.5 a letter, 20 a line, 32 a heading
 * line (a heading letter at 9), 12 between blocks, 16 above the first, and 24 to spare under the last.
 */
function wordsHeight(note: Node): number {
  const inside = Number(param(note, 'width')) - 40;
  const blocks = String(param(note, 'content')).split('\n').filter((line) => line.trim() !== '');
  const tall = blocks.reduce((sum, block) => sum + (block.startsWith('#')
    ? Math.ceil((block.replace(/^#+\s*/, '').length * 9) / inside) * 32
    : Math.ceil(block.length / Math.floor(inside / 6.5)) * 20), 0);
  return 16 + tall + 12 * (blocks.length - 1) + 24;
}

describe('the Long to Shorts workflow for n8n', () => {
  it('is one workflow, named as the dashboard names it, and runs no code and no command', () => {
    expect(document.name).toBe(RUN_WORKFLOW_NAME);
    expect(nodes.map((n) => n.type).filter((type) => !ALLOWED.includes(type))).toEqual([]);
    expect(new Set(nodes.map((n) => n.name)).size).toBe(nodes.length);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(nodes.length);
  });

  it('holds the template’s doors, each opened only with the run key, with a token that expires', () => {
    const doors = working.filter((n) => n.type === 'n8n-nodes-base.webhook');
    expect(doors.map((n) => param(n, 'path'))).toEqual(DOORS);
    for (const door of doors) {
      expect(door.parameters).toMatchObject({ httpMethod: 'POST', authentication: 'jwtAuth', responseMode: 'responseNode' });
      expect((door as { credentials?: unknown }).credentials).toEqual({ jwtAuth: { id: RUN_KEY_CREDENTIAL_ID, name: 'UwU run key' } });
    }
  });

  it('never has a key sent to it: every door and every wait checks a token signed with a stored key', () => {
    // measured on customer zero's n8n (2026-11-11): a header key was in its database in clear, for every run it kept
    // every wait but the one that waits for time alone, which nothing wakes and which holds no key
    const waits = working.filter((n) => n.type === 'n8n-nodes-base.wait' && n.name !== ASKED_AGAIN.pause);
    expect(waits.length).toBeGreaterThan(0);
    expect(working.filter((n) => n.type === 'n8n-nodes-base.wait')).toHaveLength(waits.length + 1);
    expect(byName(ASKED_AGAIN.pause).parameters).toMatchObject({ resume: 'timeInterval', unit: 'seconds' });
    expect('credentials' in byName(ASKED_AGAIN.pause)).toBe(false);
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
    expect(working.filter((n) => n.type === 'n8n-nodes-base.httpRequest' && !('credentials' in n)).map((n) => n.name)).toEqual([]);
  });

  it('never takes the owner’s sound, words or picture into the engine, which keeps what its nodes hand out with a failed run', () => {
    // all a run lends is sent from beside the engine, and what comes back painted or heard stays there (`asking.py`)
    const holds = working.filter((n) => /"responseFormat":"file"|formBinaryData|"contentType":"binaryData"/.test(JSON.stringify(n.parameters)));
    expect(holds.map((n) => n.name).sort()).toEqual(HOLDS_BYTES);
    expect(working.map((n) => String(param(n, 'url') ?? '')).filter((url) => /\/(lent|hand)\//.test(url))).toEqual([]);
    expect(working.filter((n) => String(param(n, 'url')).endsWith('/ask')).map((n) => n.name).sort()).toEqual([...ASKS].sort());
    // the service ends every ask before its node gives it up, so a slow model is told and not cut
    const bound = Number(/^ASK_SECONDS = (\d+)$/m.exec(fromRepo('addons/media/uwu_media/sending.py'))?.[1]);
    expect(bound * 1000).toBeGreaterThanOrEqual(240_000);
    for (const name of ASKS) expect((byName(name).parameters as { options: { timeout: number } }).options.timeout, name).toBeGreaterThanOrEqual((bound + 10) * 1000);
    expect(fromRepo('addons/media/uwu_media/api.py')).toContain("ASK_PATH = re.compile(r'/v1/runs/([A-Za-z0-9_-]{1,64})/ask')");
    const service = fromRepo('addons/media/uwu_media/asking.py');
    expect(service).toContain("'.jpg': ('frame', 'image/jpeg')");
    expect(service).toContain('((HANDED_WORDS, _heard), (HANDED_FILE, _painted))');
  });

  it('opens a run with exactly what the service reads, stepped when it is a clips run', () => {
    const body = String(param(byName('Open the run'), 'jsonBody'));
    const request = "$('Run requested').first().json.body";
    for (const member of [`kind: ${request}.kind`, 'id: $execution.id', 'workflowId: $workflow.id', 'workflowName: $workflow.name',
      'resumeUrl: $execution.resumeUrl', `stepped: ${request}.kind === 'clips'`]) {
      expect(body).toContain(member);
    }
    const service = fromRepo('addons/media/uwu_media/runs.py');
    for (const read of ["about.get('id')", "about.get('workflowId')", "about.get('workflowName')", "about.get('resumeUrl')", "body.get('kind')",
      "body.get('input')", "body.get('stepped', False)"]) {
      expect(service).toContain(read);
    }
  });

  it('keeps the engine’s own settings in one node of plain values, which a clips run takes where its request names none', () => {
    const recipe = byName(RECIPE);
    // the recipe is the one node of settings; the two crafts hold the model's words, and the last shapes what the
    // media service is handed of each thumbnail (their own tests below)
    expect(working.filter((n) => n.type === 'n8n-nodes-base.set').map((n) => n.name)).toEqual([RECIPE, 'Hook craft', 'Thumbnail craft', 'The words to set']);
    expect(next('Run requested')).toBe(RECIPE);
    expect(next(RECIPE)).toBe('Open the run');
    const fields = (param(recipe, 'assignments') as { assignments: { name: string; value: unknown; type: string }[] }).assignments;
    // values a person types, never an expression: a setting is read as it stands
    expect(fields.map((f) => [f.name, f.value, f.type])).toEqual([
      ['recipe.quality', 'max', 'string'],
      ['recipe.count', 3, 'number'],
      ['recipe.seconds', 0, 'number'],
      ['recipe.youtubeTries', 4, 'number'],
      ['recipe.youtubeWaitSeconds', 45, 'number'],
      ['recipe.hooks', true, 'boolean'],
      ['recipe.thumbnails', true, 'boolean'],
    ]);
    // the request's own choices are laid over the recipe's, for a clips run alone; no length is sent while the recipe names none
    const body = String(param(byName('Open the run'), 'jsonBody'));
    const [request, own] = ["$('Run requested').first().json.body", "$('Recipe').first().json.recipe"];
    expect(body).toContain(
      `input: ${request}.kind === 'clips' ? Object.assign({ quality: ${own}.quality, count: ${own}.count }, ${own}.seconds > 0 ? { seconds: ${own}.seconds } : {}, ${request}.input ?? {}) : ${request}.input ?? {}`,
    );
    // the service's own defaults are the recipe's, and it reads each of the three by that name (`kinds/clips.py`)
    const kind = fromRepo('addons/media/uwu_media/kinds/clips.py');
    expect(kind).toContain("DEFAULT_QUALITY = 'max'");
    expect(kind).toContain('DEFAULT_COUNT, MOST_CLIPS = 3, 5');
    for (const read of ["given.get('quality', DEFAULT_QUALITY)", "given.get('count', DEFAULT_COUNT)", "given.get('seconds')"]) expect(kind).toContain(read);
  });

  it('asks for the video again when the service says so, waiting longer each time, as often as the recipe says', () => {
    const first = conducted()[0];
    if (!first?.goOn) throw new Error('the clips run has no first stage that decides');
    expect(first.stage).toBe(ASKED_AGAIN.stage);
    // the service: the one stage that may answer `again`, what it wakes its wait with, and the tries it lets through
    expect(fromRepo('addons/media/uwu_media/kinds/clips.py')).toContain(`work.tried('${ASKED_AGAIN.stage}', read, youtube.MAY_PASS`);
    const runs = fromRepo('addons/media/uwu_media/runs.py');
    expect(runs).toContain("'outcome': 'again', 'ended': False");
    expect(fromRepo('addons/media/uwu_media/api.py')).toContain("asked.get('try', 1), asked.get('last', True)");
    const most = /^MOST_TRIES = (\d+)$/m.exec(fromRepo('addons/media/uwu_media/steps.py'))?.[1];
    expect(most).toBeDefined();
    // each ask names its try, and says it is the last at the recipe's number, or the service's when that is lower
    const body = String(param(first.ask, 'jsonBody'));
    expect(body).toContain('try: $runIndex + 1');
    expect(body).toContain(`last: $runIndex + 1 >= Math.min(${most}, Math.max(1, Number($('Recipe').first().json.recipe.youtubeTries) || 1))`);
    // three ways on from the stage's wait, each named on the canvas
    expect(first.goOn.type).toBe('n8n-nodes-base.switch');
    const rules = (param(first.goOn, 'rules') as { values: { outputKey: string; conditions: { conditions: { leftValue: string; rightValue: string }[] } }[] }).values;
    expect(rules.map((r) => [r.outputKey, r.conditions.conditions[0]?.leftValue, r.conditions.conditions[0]?.rightValue])).toEqual([
      ['done', "={{ $json.body?.outcome ?? 'no-answer' }}", 'done'],
      ['again', "={{ $json.body?.outcome ?? 'no-answer' }}", 'again'],
      ['stop', "={{ ['done', 'again'].includes($json.body?.outcome ?? 'no-answer') ? 'answered' : 'stop' }}", 'stop'],
    ]);
    expect(next(first.goOn.name, 1)).toBe(ASKED_AGAIN.pause);
    expect(next(ASKED_AGAIN.pause)).toBe(first.ask.name);
    // the pause grows with each try and stays well inside the time the service waits at a gate to be asked
    const pause = String(param(byName(ASKED_AGAIN.pause), 'amount'));
    expect(pause).toBe("={{ Math.min(300, Math.max(5, Number($('Recipe').first().json.recipe.youtubeWaitSeconds) || 45) * ($runIndex + 1)) }}");
    const gate = Number(/^GATE_SECONDS = ([\d.]+)$/m.exec(runs)?.[1]);
    expect(gate).toBeGreaterThanOrEqual(2 * 300);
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
    expect(next('Which kind of run?', 0)).toBe(LEDGER_OPENED);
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

  it('goes on only when a stage says it is done, and stops at that stage’s own node on any other answer, or none', () => {
    const stages = conducted();
    for (const { stage, ask, wait, goOn } of stages.slice(0, -1)) {
      expect(goOn).not.toBeNull();
      // the stage that may be asked for again decides three ways (its own test); every other one, two
      const again = stage === ASKED_AGAIN.stage;
      if (!again) expect(conditionsOf((goOn as Node).name)).toMatchObject([{ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'done' }]);
      expect(outputs((goOn as Node).name)).toHaveLength(again ? 3 : 2);
      const stopped = byName(next((goOn as Node).name, again ? 2 : 1) ?? '');
      expect(stopped.type).toBe('n8n-nodes-base.stopAndError');
      expect(stopped.name).toMatch(/^Stopped at /);
      // the service's own word when it gave one; otherwise which call went unanswered, and for how long
      const { resumeAmount, resumeUnit } = wait.parameters as { resumeAmount: number; resumeUnit: string };
      expect(param(stopped, 'errorMessage')).toBe(stoppedWords(`${ask.name} got no answer within ${resumeAmount} ${resumeUnit}`));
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
    const pieceEnded = 'How did the burn or the check end?';
    for (const name of ['Wait for the burn', 'Wait for the check']) {
      expect(param(byName(name), 'options')).toEqual({});
      expect(next(name)).toBe(pieceEnded);
    }
    expect(conditionsOf(pieceEnded)).toMatchObject([{ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'succeeded' }]);
    expect(byName(next(pieceEnded, 0) ?? '').type).toBe('n8n-nodes-base.noOp');
    expect(byName(next(pieceEnded, 1) ?? '').type).toBe('n8n-nodes-base.stopAndError');
  });

  it('ends as failed unless the service said the run succeeded, and writes a run that succeeded in the ledger', () => {
    expect(conditionsOf(ENDED)).toMatchObject([{ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'succeeded' }]);
    expect(next(ENDED, 1)).toBe('Fail the run');
    expect(byName('Fail the run').type).toBe('n8n-nodes-base.stopAndError');
    expect(next(ENDED, 0)).toBe('Read the finished run');
    expect(next('Read the finished run')).toBe("Write the run's line");
    expect(next("Write the run's line")).toBe('Done');
  });

  it('lets the run go when anything in it fails, so the next run is not held behind it, and writes a clips run’s line', () => {
    expect(byName('When this workflow fails').type).toBe('n8n-nodes-base.errorTrigger');
    const release = byName(next('When this workflow fails') ?? '');
    expect(release.parameters).toMatchObject({ method: 'POST', options: { response: { response: { neverError: true } } } });
    expect(String(param(release, 'url'))).toMatch(/\/v1\/runs\/\{\{ .*\$json\.execution\?\.id.* \}\}\/abandon$/);
    // n8n runs a workflow holding an Error Trigger as its own error workflow only while none is named in its settings
    expect(document.settings).not.toHaveProperty('errorWorkflow');
    expect(next(release.name)).toBe('Read the failed run');
    expect(String(param(byName('Read the failed run'), 'url'))).toContain("$('When this workflow fails').first().json.execution?.id");
    // a burn or a check that failed has no line: the ledger's columns are a clips run's stages
    expect(next('Read the failed run')).toBe('Was it a clips run?');
    expect(conditionsOf('Was it a clips run?')).toMatchObject([
      { leftValue: '={{ $json.statusCode ?? 0 }}', rightValue: 200, operator: { type: 'number' } },
      { leftValue: "={{ $json.body?.kind ?? '' }}", rightValue: 'clips', operator: { type: 'string' } },
    ]);
    expect(next('Was it a clips run?', 0)).toBe("Write the failed run's line");
    expect(outputs('Was it a clips run?')[1] ?? []).toEqual([]);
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

  it('hands a person’s stop to the service under the run it names, and answers as the service answers', () => {
    expect(next('Cancel asked for')).toBe('Cancel the run');
    expect(next('Cancel the run')).toBe('Answer the cancel');
    const cancel = byName('Cancel the run');
    expect(cancel.parameters).toMatchObject({ method: 'POST', options: { response: { response: { neverError: true, fullResponse: true } } } });
    expect(String(param(cancel, 'url'))).toMatch(/\/v1\/runs\/\{\{ encodeURIComponent\(String\(\$json\.body\.runId \?\? ''\)\) \}\}\/cancel$/);
    // the same answer as the door that says where a run is: the service's words under the service's own status
    expect(byName('Answer the cancel').parameters).toEqual(byName('Answer with the run').parameters);
  });

  it('calls a stopped run stopped: no box says it got no answer, and its line says cancelled with no error', () => {
    const stops = document.nodes.filter((node) => node.type === 'n8n-nodes-base.stopAndError' && node.name !== 'Refused');
    expect(stops.length).toBeGreaterThan(10);
    for (const node of stops) {
      expect(String(param(node, 'errorMessage')), node.name).toMatch(/^=\{\{ \$json\.body\?\.outcome === 'cancelled' \? 'Stopped at a person\\'s word' : /);
    }
    const line = param(byName("Write the failed run's line"), 'columns') as { value: Record<string, string> };
    expect(line.value.outcome).toBe("={{ $json.body?.status === 'cancelled' ? 'cancelled' : 'failed' }}");
    expect(line.value.error).toMatch(/^=\{\{ \$json\.body\?\.status === 'cancelled' \? '' : /);
  });

  it('never fails on a question or a line in the ledger: only a run’s failure is kept', () => {
    // n8n keeps a failed execution and runs the error trigger for it; two doors asked every few seconds would flood both
    for (const name of [...QUESTIONS, LEDGER_OPENED, ...LINE_WRITERS]) {
      expect((byName(name) as { onError?: string }).onError).toBe('continueRegularOutput');
    }
    expect(param(byName('Answer with the run'), 'options')).toEqual({ responseCode: '={{ $json.statusCode ?? 503 }}' });
    const noClip = byName('Answer: no clip');
    expect(param(noClip, 'options')).toEqual({ responseCode: '={{ $json.error ? 503 : 404 }}' });
    expect(String(param(noClip, 'responseBody'))).toContain("$json.error ? 'unavailable' : 'not-found'");
    // a run's own steps fail the execution, so it is kept to read and the run is let go
    const stepsAndStart = working.filter((n) => n.type === 'n8n-nodes-base.httpRequest' && !QUESTIONS.includes(n.name) && !HOOK_LANE.includes(n.name)
      && !THUMB_LANE.includes(n.name) && !HEAR_LANE.includes(n.name));
    expect(stepsAndStart.length).toBe(13);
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
    expect(String(param(notes[0] as Node, 'content'))).toMatch(/^## Long-To-Shorts-Workflow\n/);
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

describe('the hook lane, where the model writes each clip\'s hook (ADR-166)', () => {
  it('runs between the words and the presenter, only when the recipe says so and the run was handed the model', () => {
    expect(next('Go on after the words?', 0)).toBe(HOOK_GATE);
    expect(conditionsOf(HOOK_GATE)).toMatchObject([
      { leftValue: "={{ $('Recipe').first().json.recipe.hooks }}", operator: { type: 'boolean', operation: 'true' } },
      { leftValue: "={{ $('Run requested').first().json.body.model?.pass ?? '' }}", operator: { type: 'string', operation: 'notEmpty' } },
      NOT_STORIES,
    ]);
    expect(next(HOOK_GATE, 1)).toBe('Find the presenter');
    // every node of the lane leads to the next, and the last to the presenter
    expect([...HOOK_LANE.slice(1), 'Find the presenter'].map((name, i) => [next(HOOK_LANE[i] ?? '', 0), name])).toEqual(
      [...HOOK_LANE.slice(1), 'Find the presenter'].map((name) => [name, name]),
    );
  });

  it('asks the words stage to lend what the model hears, and the render to draw what came back, only when the model is used', () => {
    expect(String(param(byName('Read the words'), 'jsonBody'))).toBe(`={{ JSON.stringify({ resumeUrl: $execution.resumeUrl, given: { lend: ${LENDS}, spell: ${SPELLS} } }) }}`);
    expect(String(param(byName('Render the clips'), 'jsonBody'))).toBe(
      "={{ JSON.stringify({ resumeUrl: $execution.resumeUrl, given: { lines: $('Gather the hooks').isExecuted ? ($('Gather the hooks').first().json.lines ?? []) : [] } }) }}",
    );
    // the service's own words: what a stage is handed, and the files a run lends
    const kind = fromRepo('addons/media/uwu_media/kinds/clips.py');
    expect(kind).toContain("work.handed('words').get('lend') is True");
    expect(kind).toContain("work.handed('render')");
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("LENT_FILE = re.compile(r'clip-[1-9]-(?:sound\\.ogg|words\\.json|frame\\.jpg)|hear-[1-9]\\d{0,2}\\.mp3')");
  });

  it('lets a stories run pass by the hook lane, the thumbnail lane and the lending, and leaves a clips run as it was', () => {
    /** Every other value as a run that asked for both, was handed the model, and named `format` in its input. */
    const runOf = (format?: string) => (name: string) => ({
      first: () => ({
        json: name === 'Recipe' ? { recipe: { hooks: true, thumbnails: true } } : { body: { input: format ? { format } : {}, model: { url: 'u', pass: 'p' } } },
      }),
    });
    const evaluate = (expression: string, format?: string): unknown => new Function('$', `return ${expression}`)(runOf(format));
    const holds = (name: string, format?: string): boolean =>
      conditionsOf(name).every(({ leftValue, rightValue, operator }) => {
        const value = evaluate(leftValue.replace(/^=\{\{ /, '').replace(/ \}\}$/, ''), format);
        if (operator.type === 'boolean') return value === true;
        return (operator as { operation?: string }).operation === 'notEquals' ? value !== rightValue : value !== '';
      });
    const lend = /lend: (.*), spell: /.exec(String(param(byName('Read the words'), 'jsonBody')))?.[1] ?? 'no lend';
    const saidBy = (format?: string): unknown[] => [holds(HOOK_GATE, format), holds(THUMB_GATE, format), evaluate(lend, format)];
    expect(saidBy('stories')).toEqual([false, false, false]);
    expect(saidBy()).toEqual([true, true, true]);
  });

  it('hands the words stage the gateway its captions\' spelling is asked from, for a story too, and nothing without the model (ADR-247)', () => {
    /** What the words stage is handed by a run that was started with `body`, read as the service reads it. */
    const handed = (body: Record<string, unknown>): { spell: unknown } => {
      const expression = String(param(byName('Read the words'), 'jsonBody')).replace(/^=\{\{ /, '').replace(/ \}\}$/, '');
      const from = (name: string) => ({ first: () => ({ json: name === 'Recipe' ? { recipe: { hooks: false, thumbnails: false } } : { body } }) });
      const sent = String(new Function('$', '$execution', `return ${expression}`)(from, { resumeUrl: 'http://n8n:5678/wait' }));
      return (JSON.parse(sent) as { given: { spell: unknown } }).given;
    };
    const model = { url: 'https://app.example/api/engine-model', pass: 'sealed' };
    expect(handed({ input: {}, model }).spell).toEqual(model);
    expect(handed({ input: { format: 'stories' }, model }).spell).toEqual(model);
    expect(handed({ input: {} }).spell).toBeNull();
    expect(handed({ input: {}, model: { url: model.url } }).spell).toBeNull();
    expect(fromRepo('addons/media/uwu_media/kinds/clips.py')).toContain("gateway_of(work.handed('words'))");
  });

  it('carries the craft word for word as the room keeps it, and hands the gateway each standing clip\'s sound and lines', () => {
    const craft = (param(byName('Hook craft'), 'assignments') as { assignments: { name: string; value: unknown }[] }).assignments;
    expect(craft.map((field) => [field.name, field.value])).toEqual([['craft', HOOK_CRAFT]]);
    expect(param(byName('Hook craft'), 'includeOtherFields')).toBe(true);
    expect(param(byName('Clips to hook'), 'fieldToSplitOut')).toBe('body.findings.clips');
    expect(String(JSON.stringify(param(byName('Clips still standing'), 'conditions')))).toContain('$json.dropped === null');
    expect(byName('Write the hook').parameters).toMatchObject(toService);
    expect(askedBy('Write the hook')).toBe(
      "={{ JSON.stringify({ url: $('Run requested').first().json.body.model.url, file: 'clip-' + $json.n + '-sound.ogg', lines: 'clip-' + $json.n + '-words.json', "
      + "fields: { pass: $('Run requested').first().json.body.model.pass, shape: 'hook', craft: $('Hook craft').first().json.craft } }) }}",
    );
    // the fields the gateway reads (`engine-model/`): the service adds the sound and the lines it lends
    const gateway = gatewaySource();
    for (const name of ['pass', 'shape', 'craft', 'lines', 'sound']) expect(gateway).toContain(`form.get('${name}')`);
  });

  it('never stops a run: a clip whose hook cannot be had is made without one, and the lane always hands the presenter on', () => {
    for (const name of ['Write the hook']) {
      const node = byName(name) as { onError?: string; retryOnFail?: boolean };
      expect(node.onError, name).toBe('continueRegularOutput');
      // the model is asked once a clip: the gateway itself asks again for a passing failure
      expect(node.retryOnFail, name).toBeUndefined();
    }
    for (const name of ['Clips still standing', 'Gather the hooks']) expect((byName(name) as { alwaysOutputData?: boolean }).alwaysOutputData, name).toBe(true);
    expect(byName('Gather the hooks').parameters).toMatchObject({ aggregate: 'aggregateAllItemData', destinationFieldName: 'lines' });
    // a line that is no line is left out by the service, one clip at a time (`kinds/clips.py`, `_handed_lines`)
    expect(fromRepo('addons/media/uwu_media/kinds/clips.py')).toContain('line = hook.line_of(asked)');
  });
});

describe('the thumbnail lane, where the model designs and paints each clip\'s thumbnail (ADR-167)', () => {
  it('runs between the checks and keeping the clips, only when the recipe says so and the run was handed the model', () => {
    expect(next('Go on after the checks?', 0)).toBe(THUMB_GATE);
    expect(conditionsOf(THUMB_GATE)).toMatchObject([
      { leftValue: "={{ $('Recipe').first().json.recipe.thumbnails }}", operator: { type: 'boolean', operation: 'true' } },
      { leftValue: "={{ $('Run requested').first().json.body.model?.pass ?? '' }}", operator: { type: 'string', operation: 'notEmpty' } },
      NOT_STORIES,
    ]);
    expect(next(THUMB_GATE, 1)).toBe('Keep the clips');
    // every node of the lane leads to the next, and the last to keeping the clips
    expect([...THUMB_LANE.slice(1), 'Keep the clips'].map((name, i) => [next(THUMB_LANE[i] ?? '', 0), name])).toEqual(
      [...THUMB_LANE.slice(1), 'Keep the clips'].map((name) => [name, name]),
    );
  });

  it('carries both crafts word for word as the room keeps them, and has the gateway sent each clip\'s sound, then its sealed idea and frame', () => {
    const craft = (param(byName('Thumbnail craft'), 'assignments') as { assignments: { name: string; value: unknown }[] }).assignments;
    expect(craft.map((field) => [field.name, field.value])).toEqual([['idea', THUMBNAIL_IDEA_CRAFT], ['picture', THUMBNAIL_PICTURE_CRAFT], ['style', 'story']]);
    expect(param(byName('Thumbnail craft'), 'includeOtherFields')).toBe(true);
    expect(param(byName('Clips to dress'), 'fieldToSplitOut')).toBe('body.findings.clips');
    // a clip framed on its scene is lent no frame, so nothing would be painted from its idea (`_inspect` in kinds/clips.py)
    expect((param(byName('Clips that passed'), 'conditions') as { conditions: { leftValue: string }[] }).conditions[0]?.leftValue).toBe(
      "={{ $json.dropped === null && Number.isInteger($json.n) && $json.frame !== 'scene' }}",
    );
    expect(byName('Design the idea').parameters).toMatchObject(toService);
    expect(askedBy('Design the idea')).toBe(
      "={{ JSON.stringify({ url: $('Run requested').first().json.body.model.url, file: 'clip-' + $json.n + '-sound.ogg', "
      + "fields: { pass: $('Run requested').first().json.body.model.pass, shape: 'idea', n: String($json.n), "
      + "style: $('Thumbnail craft').first().json.style, craft: $('Thumbnail craft').first().json.idea } }) }}",
    );
    expect(JSON.stringify(param(byName('Ideas to paint'), 'conditions'))).toContain('$json.ok === true');
    expect(byName('Paint the scene').parameters).toMatchObject(toService);
    // the frame goes to the gateway from beside the engine, and the painted scene stays there under the name kept
    expect(askedBy('Paint the scene')).toBe(
      "={{ JSON.stringify({ url: $('Run requested').first().json.body.model.url, file: 'clip-' + $json.n + '-frame.jpg', keep: 'clip-' + $json.n + '-scene', "
      + "fields: { pass: $('Run requested').first().json.body.model.pass, shape: 'scene', n: String($json.n), "
      + "seal: $json.seal, craft: $('Thumbnail craft').first().json.picture } }) }}",
    );
    const gateway = gatewaySource();
    for (const name of ['pass', 'shape', 'n', 'style', 'craft', 'sound', 'seal', 'frame']) expect(gateway).toContain(`form.get('${name}')`);
    expect(gateway).toContain('picture: { bytes: scene.bytes, type: scene.type }');
  });

  it('hands the words to set on each scene to the last stage', () => {
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("HANDED_FILE = re.compile(r'clip-[1-9]-scene')");
    // the words come from the idea the gateway sealed and painted; only what the service reads is handed on
    const words = (param(byName('The words to set'), 'assignments') as { assignments: { name: string; value: string; type: string }[] }).assignments;
    expect(words.map((field) => [field.name, field.type, field.value])).toEqual([
      ['n', 'number', "={{ $('Ideas to paint').item.json.n ?? 0 }}"],
      ['words', 'string', "={{ $('Ideas to paint').item.json.words ?? '' }}"],
      ['band', 'string', "={{ $('Ideas to paint').item.json.band ?? '' }}"],
      ['lettering', 'string', "={{ $('Ideas to paint').item.json.lettering ?? '' }}"],
    ]);
    expect(param(byName('The words to set'), 'includeOtherFields')).toBeFalsy();
    expect(byName('Gather the thumbnails').parameters).toMatchObject({ aggregate: 'aggregateAllItemData', destinationFieldName: 'thumbs' });
    expect(String(param(byName('Keep the clips'), 'jsonBody'))).toBe(
      "={{ JSON.stringify({ resumeUrl: $execution.resumeUrl, given: { thumbs: $('Gather the thumbnails').isExecuted ? ($('Gather the thumbnails').first().json.thumbs ?? []) : [] } }) }}",
    );
    const thumb = fromRepo('addons/media/uwu_media/clips/thumb.py');
    for (const read of ["asked.get('n')", "asked.get('words')", "asked.get('band')", "asked.get('lettering')"]) expect(thumb).toContain(read);
    expect(fromRepo('addons/media/uwu_media/kinds/clips.py')).toContain("work.handed('store').get('thumbs')");
  });

  it('never stops a run: a clip whose thumbnail cannot be had keeps its poster, and the lane always hands the last stage on', () => {
    for (const name of ['Design the idea', 'Paint the scene']) {
      const node = byName(name) as { onError?: string; retryOnFail?: boolean };
      expect(node.onError, name).toBe('continueRegularOutput');
      // the model is asked once a clip: the gateway and the painter's own loop are the tries
      expect(node.retryOnFail, name).toBeUndefined();
    }
    for (const name of ['Clips that passed', 'Ideas to paint', 'Gather the thumbnails']) {
      expect((byName(name) as { alwaysOutputData?: boolean }).alwaysOutputData, name).toBe(true);
    }
  });
});

describe('the owner’s file lane, where a YouTube video comes from its owner (ADR-173)', () => {
  const ownerStages = (): string[] => {
    const line = /^STAGES = \(([^)]*)\)$/m.exec(fromRepo('addons/media/uwu_media/kinds/owner_file.py'))?.[1] ?? '';
    return [...line.matchAll(/'([a-z-]+)'/g)].map((match) => match[1] ?? '');
  };
  const suffixOf = (name: string): string => String((param(byName(name), 'options') as { webhookSuffix?: string }).webhookSuffix);
  /** A number of seconds the service's intake says outright, read from its source: a line gone or reshaped fails here. */
  const intakeSeconds = (name: string): number => {
    const said = new RegExp(`^${name} = (\\d+(?:\\.\\d+)?)$`, 'm').exec(fromRepo('addons/media/uwu_media/intake.py'))?.[1];
    if (said === undefined) throw new Error(`intake.py says no number for ${name}`);
    return Number(said);
  };

  it('sends a run whose request names the owner’s file to its lane, and every other to read the video', () => {
    expect(next(LEDGER_OPENED)).toBe(SOURCE_SWITCH);
    expect(next(SOURCE_SWITCH, 0)).toBe('Read the video');
    expect(next(SOURCE_SWITCH, 1)).toBe(FILE_WAIT.ask);
    const rules = (param(byName(SOURCE_SWITCH), 'rules') as { values: { conditions: { conditions: { leftValue: string; rightValue: string }[] } }[] }).values;
    expect(rules.map((rule) => rule.conditions.conditions[0])).toMatchObject([
      { leftValue: "={{ $('Run requested').first().json.body.input?.source ?? 'link' }}", rightValue: 'link' },
      { leftValue: "={{ $('Run requested').first().json.body.input?.source ?? 'link' }}", rightValue: 'owner-file' },
    ]);
    expect(fromRepo('addons/media/uwu_media/kinds/owner_file.py')).toContain("OWNER_FILE = 'owner-file'");
  });

  it('waits for the whole file at the wait the service wakes, then asks for each of the lane’s own stages in turn', () => {
    expect(byName(FILE_WAIT.ask).parameters).toMatchObject({ method: 'POST', url: '=http://uwu-media:8080/v1/intake/{{ $execution.id }}/wait' });
    expect(String(param(byName(FILE_WAIT.ask), 'jsonBody'))).toContain('resumeUrl: $execution.resumeUrl');
    expect(next(FILE_WAIT.ask)).toBe(FILE_WAIT.wait);
    expect(suffixOf(FILE_WAIT.wait)).toBe(/^STEP = '([a-z-]+)'/m.exec(fromRepo('addons/media/uwu_media/intake.py'))?.[1]);
    // the run's pass lives three hours from its start (W-211): the wait for the file takes two of them at most, and the
    // wait for its check may take more of what is left when the worker is busy
    expect(byName(FILE_WAIT.wait).parameters).toMatchObject({ resumeAmount: 2, resumeUnit: 'hours' });
    expect(next(FILE_WAIT.wait)).toBe(FILE_WAIT.goOn);
    expect(next(FILE_WAIT.goOn, 1)).toBe(FILE_WAIT.stopped);
    let at = next(FILE_WAIT.goOn, 0);
    const [receive, hear] = ownerStages();
    for (const stage of [receive, hear]) {
      const ask = byName(at ?? '');
      expect(ask.parameters).toMatchObject({ method: 'POST', url: `=http://uwu-media:8080/v1/runs/{{ $execution.id }}/steps/${stage}` });
      const wait = next(ask.name) ?? '';
      expect(suffixOf(wait)).toBe(stage);
      const goOn = next(wait) ?? '';
      expect(conditionsOf(goOn)).toMatchObject([{ leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'done' }]);
      const stopped = byName(next(goOn, 1) ?? '');
      expect(stopped.type).toBe('n8n-nodes-base.stopAndError');
      at = next(goOn, 0);
    }
    expect(at).toBe(HEAR_LANE[0]);
    expect(ownerStages().slice(2)).toEqual(serviceStages().slice(1));
  });

  it('gives the check as long as the file, the service’s whole-upload total, so a busy worker costs no finished file', () => {
    const total = intakeSeconds('FILE_TOTAL_SECONDS');
    expect(total).toBe(7200);
    expect(intakeSeconds('FILE_IDLE_SECONDS')).toBe(1800);
    for (const [name, suffix] of [[FILE_WAIT.wait, 'file'], [FILE_CHECK.wait, 'receive']] as const) {
      expect(byName(name).parameters, name).toMatchObject({ incomingAuthentication: 'jwtAuth', limitWaitTime: true,
        limitType: 'afterTimeInterval', resumeAmount: expect.any(Number), resumeUnit: 'hours' });
      expect(Number(param(byName(name), 'resumeAmount')) * 3600, name).toBe(total);
      expect(suffixOf(name), name).toBe(suffix);
    }
    expect(byName(FILE_CHECK.wait)).toMatchObject({ webhookId: '8b3f6d20-1e4a-4c5b-9d7e-00000000000c' });
  });

  it('goes on only from a file that passed its check, and stops any other with the service’s own words first', () => {
    expect(next(FILE_CHECK.wait)).toBe(FILE_CHECK.goOn);
    expect(conditionsOf(FILE_CHECK.goOn)).toMatchObject([
      { leftValue: "={{ $json.body?.outcome ?? 'no-answer' }}", rightValue: 'done', operator: { operation: 'equals' } },
    ]);
    expect(next(FILE_CHECK.goOn, 1)).toBe(FILE_CHECK.stopped);
    expect(byName(FILE_CHECK.stopped).type).toBe('n8n-nodes-base.stopAndError');
    expect(param(byName(FILE_CHECK.stopped), 'errorMessage')).toBe(stoppedWords('Check the file got no answer within 2 hours'));
    // the note tells the service's rule (`clips/verify.py`): the very size, or a length within a second
    expect(fromRepo('addons/media/uwu_media/clips/verify.py')).toContain('MOST_DURATION_GAP_MS = 1000');
    expect(param(byName(FILE_CHECK.note), 'content')).toBe(
      '### The file checked\nThe original byte size must match, or the duration must be within one second of YouTube’s. Otherwise the run stops.');
    // an ordinary stage keeps its own wait: the moments' stays at fifteen minutes
    expect(param(byName('Stopped at the moments'), 'errorMessage')).toBe(stoppedWords('Choose the moments got no answer within 15 minutes'));
  });

  it('hears every chunk the service lent through the model’s gateway, leaves what each was heard as with the run, and goes on to the moments', () => {
    for (const [i, name] of HEAR_LANE.entries()) {
      if (i > 0) expect(next(HEAR_LANE[i - 1] ?? '')).toBe(name);
    }
    expect(next(HEAR_LANE.at(-1) ?? '')).toBe('Choose the moments');
    expect(param(byName('Chunks to hear'), 'fieldToSplitOut')).toBe('body.findings.chunks');
    expect(fromRepo('addons/media/uwu_media/kinds/owner_file.py')).toContain("{'chunks': [{'n': chunk.n} for chunk in self._chunks]}");
    const heard = byName('Hear the chunk');
    expect(heard.parameters).toMatchObject(toService);
    expect((heard as { onError?: string }).onError).toBe('continueRegularOutput');
    // n8n asks every chunk again, kept ones too, when the first one fails: the service asks that one alone again (W-306)
    expect((heard as { retryOnFail?: boolean }).retryOnFail).toBeUndefined();
    expect(fromRepo('addons/media/uwu_media/asking.py')).toContain('again=told_of is _heard');
    expect(askedBy('Hear the chunk')).toBe(
      "={{ JSON.stringify({ url: $('Run requested').first().json.body.model.url, file: 'hear-' + $json.n + '.mp3', keep: 'heard-' + $json.n, "
      + "fields: { pass: $('Run requested').first().json.body.model.pass, shape: 'words', n: String($json.n) } }) }}",
    );
    const words = fromRepo('app/src/lib/engine-model/words.ts');
    for (const field of ["form.get('n')", "form.get('sound')"]) expect(words).toContain(field);
    expect(fromRepo('app/src/lib/engine-model/gateway.ts')).toContain('words:');
    expect(fromRepo('addons/media/uwu_media/runs.py')).toContain("HANDED_WORDS = re.compile(r'heard-[1-9]\\d{0,2}')");
    // nothing is kept of a chunk that could not be heard (`asking.py`); the pick then stops as no-transcript, with its message
    expect(fromRepo('addons/media/uwu_media/clips/hear.py')).toContain("raise Failed('no-transcript')");
  });

  it('passes each stretch of the file to the service and says how much came in, as the service answers', () => {
    expect(byName('File stretch sent').parameters).toMatchObject({ options: { binaryPropertyName: 'stretch' } });
    expect(next('File stretch sent')).toBe('Pass the stretch');
    expect(byName('Pass the stretch').parameters).toMatchObject({ method: 'POST', contentType: 'binaryData', inputDataFieldName: 'stretch' });
    expect(String(param(byName('Pass the stretch'), 'url'))).toBe(
      "=http://uwu-media:8080/v1/intake/{{ encodeURIComponent(String($json.query.runId ?? '')) }}?offset={{ encodeURIComponent(String($json.query.offset ?? '')) }}&total={{ encodeURIComponent(String($json.query.total ?? '')) }}");
    expect(next('Pass the stretch')).toBe('Answer with the stretch');
    expect(next('File asked about')).toBe('Read what came in');
    expect(String(param(byName('Read what came in'), 'url'))).toBe("=http://uwu-media:8080/v1/intake/{{ encodeURIComponent(String($json.body.runId ?? '')) }}");
    expect(next('Read what came in')).toBe('Answer with what came in');
    for (const answer of ['Answer with the stretch', 'Answer with what came in']) {
      expect(param(byName(answer), 'options')).toEqual({ responseCode: '={{ $json.statusCode ?? 503 }}' });
    }
  });
});

describe('the ledger of runs, a data table inside n8n', () => {
  type Column = { name: string; type: string };
  const ledger = (): { opened: Node; columns: Column[] } => {
    const opened = byName(LEDGER_OPENED);
    return { opened, columns: (param(opened, 'columns') as { column: Column[] }).column };
  };

  it('is opened before a clips run’s first stage, made once and never changed', () => {
    const { opened, columns } = ledger();
    expect(opened.parameters).toMatchObject({ resource: 'table', operation: 'create', options: { createIfNotExists: true } });
    expect(next(SOURCE_SWITCH, 0)).toBe(conducted()[0]?.ask.name);
    expect(next(LEDGER_OPENED)).toBe(SOURCE_SWITCH);
    // n8n 2.47.3 lower-cases a table's name before it looks the table up by it, and a column's name is a word
    const name = String(param(opened, 'tableName'));
    expect(name).toBe(name.toLowerCase());
    for (const column of columns) {
      expect(column.name).toMatch(/^[a-zA-Z][a-zA-Z0-9_]*$/);
      expect(['number', 'string']).toContain(column.type);
    }
    expect(columns.map((c) => c.name)).toContain('seconds_render');
  });

  it('is written by both endings into that table, with exactly its columns in their types', () => {
    const { opened, columns } = ledger();
    for (const writer of LINE_WRITERS.map(byName)) {
      expect(writer.parameters).toMatchObject({ resource: 'row', operation: 'insert',
        dataTableId: { __rl: true, mode: 'name', value: param(opened, 'tableName') } });
      const mapped = param(writer, 'columns') as { mappingMode: string; value: Record<string, unknown>; schema: { id: string; type: string }[] };
      expect(mapped.mappingMode).toBe('defineBelow');
      expect(Object.keys(mapped.value)).toEqual(columns.map((c) => c.name));
      expect(mapped.schema.map((s) => [s.id, s.type])).toEqual(columns.map((c) => [c.name, c.type]));
    }
  });

  it('holds numbers and plain words only: of what a run was asked, its quality and its count, and never its video', () => {
    const lines = JSON.stringify(LINE_WRITERS.map((name) => param(byName(name), 'columns')));
    expect([...lines.matchAll(/\.input\?\.(\w+)/g)].map((match) => match[1]).sort()).toEqual(['count', 'quality']);
    expect(lines).not.toMatch(/link|title|channel|video/i);
    // a run that named neither was made with the recipe's, and its line says so (ADR-165)
    const made = (param(byName("Write the run's line"), 'columns') as { value: Record<string, string> }).value;
    expect(made.quality).toBe("={{ $('Run requested').first().json.body.input?.quality ?? $('Recipe').first().json.recipe.quality }}");
    expect(made.asked).toBe("={{ $('Run requested').first().json.body.input?.count ?? $('Recipe').first().json.recipe.count }}");
  });

  it('times each stage by the service’s own clock, one column a stage', () => {
    const timed = ledger().columns.filter((c) => c.name.startsWith('seconds_'));
    expect(timed).toHaveLength(serviceStages().length);
    const value = (param(byName("Write the run's line"), 'columns') as { value: Record<string, string> }).value;
    expect(timed.map((c) => /s\.id === '([a-z-]+)'/.exec(value[c.name] ?? '')?.[1])).toEqual(serviceStages());
    // `progress.py`: a stage says its own seconds
    expect(fromRepo('addons/media/uwu_media/progress.py')).toContain("out['elapsed'] = round(");
  });
});

describe('the canvas the owner reads in n8n (BUG-54)', () => {
  it('writes every note’s words above the nodes it holds, and inside the note', () => {
    for (const note of notes) {
      const box = noteBox(note);
      const tops = working.filter((n) => holds(box, footprint(n))).map((n) => at(n)[1]);
      const wordsEnd = box.top + wordsHeight(note);
      expect(wordsEnd, note.name).toBeLessThanOrEqual(box.bottom);
      expect(wordsEnd, note.name).toBeLessThanOrEqual(Math.min(...tops, box.bottom));
    }
  });

  it('puts every working node, with its name, inside one note, and no two notes over each other', () => {
    const boxes = notes.map(noteBox);
    for (const node of working) {
      expect(boxes.filter((box) => holds(box, footprint(node))).length, node.name).toBe(1);
    }
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) expect(meet(a, b)).toBe(false);
    }
  });

  it('gives each stage its own note, and every link points right but the one from the first lane to the second', () => {
    for (const { ask, wait, goOn } of conducted()) {
      const parts = [ask, wait, ...(goOn ? [goOn, ...outputs(goOn.name).slice(1).map((out) => byName(out[0]?.node ?? ''))] : [])];
      const holders = notes.filter((note) => parts.every((part) => holds(noteBox(note), footprint(part))));
      expect(holders.map((note) => note.name), ask.name).toHaveLength(1);
      expect(String(param(holders[0] as Node, 'content'))).toMatch(new RegExp(`^### \\d\\. ${ask.name}`));
    }
    const links = Object.entries(document.connections).flatMap(([from, out]) => out.main.flat().map((link) => [from, link.node] as const));
    const back = links.filter(([from, to]) => at(byName(to))[0] <= at(byName(from))[0]);
    // and the one that goes back to ask YouTube again (ADR-165)
    expect(back).toEqual([[ASKED_AGAIN.pause, 'Read the video'], ['Go on after the words?', HOOK_GATE], ['Gather the words', 'Choose the moments']]);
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
