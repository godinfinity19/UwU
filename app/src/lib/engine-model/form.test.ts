import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { readForm } from './form';

/** As much as the gateway takes (`BODY_MAX_BYTES`). */
const MAX_BYTES = 4.5 * 1024 * 1024;
const read = (request: Request): Promise<FormData | null> => readForm(request, MAX_BYTES);

/** As n8n's HTTP node writes one (the `form-data` package): twenty-six dashes and twenty-four digits. */
const BOUNDARY = `${'-'.repeat(26)}123456789012345678901234`;
const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`;
const PLAIN = 'application/x-www-form-urlencoded';
const PASS = `v2.0a1b2c3d.${'A'.repeat(480)}`;
const SOUND = Buffer.from([0x49, 0x44, 0x33, 0, 0x0d, 0x0a, 0x2d, 0x2d, 0xff, 0xfb]);

const part = (name: string, value: string | Buffer, more = ''): Buffer =>
  Buffer.concat([Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"${more}\r\n\r\n`), Buffer.from(value), Buffer.from('\r\n')]);
const END = Buffer.from(`--${BOUNDARY}--\r\n`);
const sent = (parts: readonly Buffer[], type = MULTIPART): Request => asked(Buffer.concat([...parts, END]), type);
const asked = (body: Buffer | string, type: string): Request =>
  new Request('https://dashboard.example.com/api/engine-model', { method: 'POST', body, headers: { 'content-type': type } });
/** So much of one thing after another. */
const filled = (piece: string): string => piece.repeat(Math.floor((MAX_BYTES - 1024) / piece.length));

describe('the form of an ask', () => {
  it('is taken apart as n8n sends it: its fields as text, its sound as a file, to the byte', async () => {
    const file = '; filename="chunk-7.mp3"\r\nContent-Type: audio/mpeg';
    const form = await read(sent([part('pass', PASS), part('shape', 'words'), part('n', '7'), part('sound', SOUND, file)]));
    expect([form?.get('pass'), form?.get('shape'), form?.get('n')]).toEqual([PASS, 'words', '7']);
    const sound = form?.get('sound');
    expect(sound instanceof Blob && SOUND.equals(Buffer.from(await sound.arrayBuffer()))).toBe(true);
  });

  it('has room for the largest ask the workflow has the service beside it send', async () => {
    const workflow = JSON.parse(readFileSync(fileURLToPath(new URL('../templates/content-repost/n8n-workflow.json', import.meta.url)), 'utf8')) as {
      nodes: { parameters: { jsonBody?: string } }[];
    };
    // the service sends the fields it is asked to (`uwu_media/asking.py`), then the lines it lends, when asked, and the file
    const asks = workflow.nodes.flatMap(({ parameters }) => {
      const [, fields] = /fields: \{ (.*) \} \}\) \}\}$/.exec(parameters.jsonBody ?? '') ?? [];
      if (!fields) return [];
      const names = [...fields.matchAll(/(?:^|, )([a-z]+):/g)].map((match) => match[1] ?? '');
      const file = parameters.jsonBody?.includes("-frame.jpg'") ? 'frame' : 'sound';
      return [[...names, ...(parameters.jsonBody?.includes('lines:') ? ['lines'] : []), file]];
    });
    expect(asks).toHaveLength(4);
    for (const names of asks) {
      const form = await read(sent(names.map((name) => part(name, 'x'))));
      expect([...(form?.keys() ?? [])]).toEqual(names);
    }
  });

  it('is taken as the media service sends it as well: a pass and a shape, written the way an address is', async () => {
    const form = await read(asked(new URLSearchParams({ pass: PASS, shape: 'file' }).toString(), PLAIN));
    expect([form?.get('pass'), form?.get('shape')]).toEqual([PASS, 'file']);
  });

  it('is what the platform itself writes, whatever it draws between the parts', async () => {
    const fields = new FormData();
    fields.set('shape', 'words');
    fields.set('sound', new Blob([SOUND]), 'a');
    const request = new Request('https://dashboard.example.com/', { method: 'POST', body: fields });
    expect([...((await read(request))?.keys() ?? [])]).toEqual(['shape', 'sound']);
  });
});

describe('a body that is no ask', () => {
  it('is not read when it is of another type, or does not say what stands between its parts', async () => {
    for (const type of ['', 'text/plain', 'application/json', 'multipart/form-data', 'multipart/mixed; boundary=b', 'x-multipart/form-data; boundary=b']) {
      const request = asked('--b\r\nContent-Disposition: form-data; name="shape"\r\n\r\nfile\r\n--b--\r\n', type);
      expect(await read(request), type).toBeNull();
      expect(request.bodyUsed, type).toBe(false);
    }
  });

  it('is not looked through for words as long as its sender likes, which would hold up everybody for their square', async () => {
    const long = '-'.repeat(2_000);
    const field = 'Content-Disposition: form-data; name="shape"\r\n\r\nfile\r\n';
    const forms: Readonly<Record<string, Request>> = {
      'said once': asked(`--${long}\r\n${field}--${long}--\r\n`, `multipart/form-data; boundary=${long}`),
      'said beside short ones, which one reader finds and another does not': sent([part('shape', 'file')], `multipart/form-data; x="boundary=${BOUNDARY}"; boundary=${long}`),
    };
    for (const [what, request] of Object.entries(forms)) {
      expect(await read(request), what).toBeNull();
      expect(request.bodyUsed, what).toBe(false);
    }
  });

  it('is not taken apart when it holds more than any ask, which would hold up everybody for as long', async () => {
    const field = part('a', '');
    const none: Readonly<Record<string, Request>> = {
      'one part more than any ask has': sent(Array<Buffer>(9).fill(field)),
      'as many parts as go in': sent(Array<Buffer>(Math.floor((MAX_BYTES - 1024) / field.length)).fill(field)),
      'a part with a head of many lines': sent([part('a', 'x', `\r\n${filled('a:\r\n').slice(0, -2)}`)]),
      'a part with a long name': sent([part(filled('%0A'), 'x')]),
      'as many plain fields as go in': asked(filled('&a'), PLAIN),
    };
    for (const [what, request] of Object.entries(none)) expect(await read(request), what).toBeNull();
  });

  it('is one whose parts begin elsewhere than at its start, or with other words than its type says', async () => {
    const fields = [part('shape', 'file')];
    expect(await read(sent([Buffer.from('\r\n'), ...fields]))).toBeNull();
    expect(await read(sent(fields, 'multipart/form-data; boundary=other'))).toBeNull();
  });

  it('is one past the most any ask holds, whatever length it says', async () => {
    const fits = [part('shape', 'file'), part('sound', Buffer.alloc(MAX_BYTES - 1024))];
    expect(await read(sent(fits))).not.toBeNull();
    expect(await read(sent([...fits, part('more', Buffer.alloc(1024))]))).toBeNull();
  });
});
