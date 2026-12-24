import type { Connections, Step } from '@/lib/products/profiles/source';

/**
 * ── What Long to Shorts has on a customer's own engine where the company had its own steps ──
 *
 * A form on that engine starts a run, the answers to the dashboard become plain steps, and a finished run's clips are
 * sent once each to an address the customer types in, with a key of the customer's own. A table on the same engine keeps
 * that a send was started and what came of it: one nobody answered is unknown and is never made again on a guess. No step runs
 * code, as in the workflow itself (ADR-115). Every other step of the workflow is the file's own.
 */

type Place = readonly [number, number];

const FORM = 'Ask for a run';
const CHECK = 'Check this server';
const LINK = 'Video link';
const DELIVERY = 'Where clips go';
const RECEIPTS = 'long to shorts receipts';
const MEDIA = 'http://uwu-media:8080';

const to = (node: string) => ({ main: [[{ node, type: 'main', index: 0 }]] });
/** Ids after the last one the workflow file uses, in its own form. */
const idOf = (n: number): string => `4c7e2a10-5b3d-4f6e-9a1c-0000000001${String(n).padStart(2, '0')}`;

const step = (n: number, name: string, type: string, typeVersion: number, position: Place, parameters: object, more: object = {}): Step => ({
  id: idOf(n),
  name,
  type: `n8n-nodes-base.${type}`,
  typeVersion,
  position,
  parameters,
  ...more,
});

const note = (n: number, name: string, position: Place, [width, height]: Place, content: string): Step =>
  step(n, name, 'stickyNote', 1, position, { content, width, height, color: 7 });

const assigned = (n: number, name: string, value: string, type: string) => ({ id: idOf(n), name, value, type });

const only = (n: number, leftValue: string) => ({
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
    conditions: [{ id: idOf(n), leftValue, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and',
  },
  options: {},
});

const keyed = (name: string) => ({ credentials: { httpHeaderAuth: { name } } });
const WITH_KEY = { authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth' };
const answered = (responseFormat: 'file' | 'text') => ({ response: { response: { fullResponse: true, neverError: true, responseFormat } } });

export const TRIGGER_STEPS: readonly Step[] = [
  note(
    1,
    'Note: start a run',
    [-300, -460],
    [2240, 760],
    '### Start a run\nOpen the form of **Ask for a run** on this server, sign in with the login you made for it, and send it. **Recipe** holds this engine\'s own settings: the picture\'s quality (max, fast or fhd), how many clips, how many seconds each lasts at least (0 leaves the length to the media service), and how often a source is asked again.\nThe media service opens the run. A clips run then opens its ledger and goes stage by stage, on the right. The server check is worked in one piece, here.',
  ),
  step(
    2,
    FORM,
    'formTrigger',
    2.2,
    [-220, 0],
    {
      authentication: 'basicAuth',
      formTitle: 'Long to Shorts',
      formDescription: 'Make short clips from one long video, or check that this server can.',
      formFields: {
        values: [
          { fieldLabel: 'What to do', fieldType: 'dropdown', fieldOptions: { values: [{ option: 'Make clips' }, { option: CHECK }] }, requiredField: true },
          { fieldLabel: LINK, fieldType: 'text', requiredField: false },
        ],
      },
      responseMode: 'onReceived',
      options: {},
    },
    { credentials: { httpBasicAuth: { name: 'Form login' } } },
  ),
  // the rest of the workflow reads a run's ask from this step, so it keeps the name and the shape the webhook gave it
  step(3, 'Run requested', 'set', 3.4, [0, 0], {
    mode: 'manual',
    assignments: {
      assignments: [
        assigned(4, 'body.kind', `={{ $json['What to do'] === '${CHECK}' ? 'check' : 'clips' }}`, 'string'),
        assigned(5, 'body.input', `={{ $json['What to do'] === '${CHECK}' ? {} : { link: String($json['${LINK}'] ?? '').trim() } }}`, 'object'),
      ],
    },
    options: {},
  }),
  step(6, 'Answer: run started', 'noOp', 1, [880, -120], {}),
  step(7, 'Answer: run refused', 'noOp', 1, [880, 120], {}),
];

export const TRIGGER_LINKS: Connections = {
  [FORM]: to('Run requested'),
  'Run requested': to('Recipe'),
  'Answer: run started': to('Which kind of run?'),
  'Answer: run refused': to('Refused'),
};

const COLUMNS = [
  ['run', 'number'],
  ['clip', 'number'],
  ['file', 'string'],
  ['outcome', 'string'],
  ['status', 'number'],
].map(([name, type]) => ({ name, type }));

/** One line added to the receipts, never changed after: what a clip's send came to is a line of its own. */
const receiptLine = (n: number, name: string, position: Place, outcome: string, status: string | null): Step =>
  step(n, name, 'dataTable', 1.1, position, {
    resource: 'row',
    operation: 'insert',
    dataTableId: { __rl: true, mode: 'name', value: RECEIPTS },
    columns: {
      mappingMode: 'defineBelow',
      value: {
        run: '={{ Number($execution.id) || null }}',
        clip: "={{ $('Clips to deliver').item.json.n }}",
        file: "={{ $('Clips to deliver').item.json.file }}",
        outcome,
        status,
      },
      matchingColumns: [],
      schema: COLUMNS.map(({ name: id, type }) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type, canBeUsedToMatch: true })),
      attemptToConvertTypes: false,
      convertFieldsToString: false,
    },
    options: {},
  });

export const DELIVERY_STEPS: readonly Step[] = [
  step(20, 'Done', 'noOp', 1, [9780, 460], {}),
  note(
    21,
    'Note: where clips go',
    [10_000, 300],
    [2060, 580],
    '### Where clips go\nType the address that takes your clips into **Where clips go**, and give **Send the clip** a key of your own for it. With no address, the clips stay on this server.\nEach clip is sent once. The data table "long to shorts receipts" gets a line when a clip is started and another with what came of it: delivered, refused, or unknown when no answer came or the other side broke. A clip that is unknown, or started and nothing more, is yours to look into: it may have arrived, so nothing here sends it again.',
  ),
  step(22, 'Open the receipts', 'dataTable', 1.1, [10_080, 660], {
    resource: 'table',
    operation: 'create',
    tableName: RECEIPTS,
    columns: { column: COLUMNS },
    options: { createIfNotExists: true },
  }),
  step(23, DELIVERY, 'set', 3.4, [10_300, 660], {
    mode: 'manual',
    assignments: {
      assignments: [
        assigned(24, 'delivery.address', '', 'string'),
        assigned(25, 'delivery.clips', "={{ $('Read the finished run').first().json.body?.result?.clips ?? [] }}", 'array'),
      ],
    },
    options: {},
  }),
  step(26, 'A place for clips?', 'filter', 2.2, [10_520, 660], only(27, '={{ $json.delivery.address.trim() !== "" }}')),
  step(28, 'Clips to deliver', 'splitOut', 1, [10_740, 660], { fieldToSplitOut: 'delivery.clips', options: {} }),
  receiptLine(34, 'Keep the start', [10_960, 660], 'started', null),
  step(
    29,
    'Fetch the clip',
    'httpRequest',
    4.2,
    [11_180, 660],
    {
      ...WITH_KEY,
      method: 'GET',
      url: `=${MEDIA}/v1/files/{{ encodeURIComponent(String($execution.id)) }}/{{ encodeURIComponent(String($('Clips to deliver').item.json.file ?? '')) }}`,
      options: { timeout: 120_000, ...answered('file') },
    },
    keyed('UwU media key'),
  ),
  step(30, 'Clips that were read', 'filter', 2.2, [11_400, 660], only(31, '={{ $json.statusCode === 200 }}')),
  step(
    32,
    'Send the clip',
    'httpRequest',
    4.2,
    [11_620, 660],
    {
      ...WITH_KEY,
      method: 'POST',
      url: `={{ $('${DELIVERY}').first().json.delivery.address }}`,
      sendBody: true,
      contentType: 'binaryData',
      inputDataFieldName: 'data',
      options: { timeout: 300_000, ...answered('text') },
    },
    { ...keyed('Your delivery key'), onError: 'continueRegularOutput' },
  ),
  // a side that broke or timed out may have kept the clip, so only its own no is a refusal
  receiptLine(33, 'Keep the receipt', [11_840, 660], "={{ !$json.statusCode || $json.statusCode >= 500 ? 'unknown' : $json.statusCode < 300 ? 'delivered' : 'refused' }}", '={{ $json.statusCode ?? null }}'),
];

const IN_ORDER = DELIVERY_STEPS.filter(({ type }) => type !== 'n8n-nodes-base.stickyNote').map(({ name }) => name);

export const DELIVERY_LINKS: Connections = Object.fromEntries(IN_ORDER.slice(0, -1).map((name, index) => [name, to(IN_ORDER[index + 1] ?? '')]));

export const ABOUT_STEPS: readonly Step[] = [
  note(
    40,
    'Note: about this workflow',
    [-800, -760],
    [480, 620],
    '## Long-To-Shorts-Workflow\n\nOne long video in, short vertical clips out, made on this server by the UwU media service that runs beside n8n. This copy is yours: change any step.\n\nA stage is a call that asks the media service for it, a wait the service wakes when it ends, and a decision to go on. A stage that fails stops at its own red node.\n\nEvery clips run is one line in the data table "long to shorts runs", and every clip sent is one line in "long to shorts receipts".\n\nNo step here runs code or a command, and no key is typed into one: every key is a credential you make on this engine. The hook and thumbnail lanes and the hearing of a file of your own ask a function of the company. This copy has no connection to it, so they are passed by or not offered.',
  ),
];
