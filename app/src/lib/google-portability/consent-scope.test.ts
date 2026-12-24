import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * No address but this folder's consent may carry a Data Portability scope: Google lets it travel with no other scope,
 * and an address can only carry what its code names. So the whole tree is read for a file that spells such a scope or
 * takes the constant that does, comments included.
 */

const APP = fileURLToPath(new URL('../../..', import.meta.url));
const ROOTS = ['src', 'worker', 'public'];
const TEXT = /\.(?:[cm]?[jt]sx?|json|html)$/;
/** The constant, or a scope however it is written; the API's own host, `dataportability.googleapis.com`, is neither. */
const CARRIES_SCOPE = /\bPORTABILITY_SCOPE\b|\bdataportability\b(?!\.googleapis\.com)/;

/** The consent's own file, and the stand-in, which answers the scope as Google would and builds no address. */
const MAY_NAME_IT = ['src/lib/google-portability/consent.ts', 'src/lib/google-portability/stand-in.ts'];

const sources = ROOTS.flatMap((root) =>
  readdirSync(join(APP, root), { recursive: true, encoding: 'utf8' })
    .filter((name) => TEXT.test(name) && !name.includes('.test.'))
    .map((name) => join(APP, root, name)),
);

describe('a Data Portability scope', () => {
  it('is named by this consent alone, so no other address can carry it', { timeout: 20_000 }, () => {
    const naming = sources.filter((path) => CARRIES_SCOPE.test(readFileSync(path, 'utf8'))).map((path) => relative(APP, path).split(sep).join('/'));
    expect(naming.sort()).toEqual(MAY_NAME_IT);
  });

  it('is found however a file brings it in', () => {
    expect(CARRIES_SCOPE.test("const scope = 'https://www.googleapis.com/auth/dataportability.myactivity.search'")).toBe(true);
    expect(CARRIES_SCOPE.test("const scope = `${AUTH}/` + 'dataportability.youtube.public_videos'")).toBe(true);
    expect(CARRIES_SCOPE.test('const scope = `${AUTH}dataportability.youtube.public_videos`')).toBe(true);
    expect(CARRIES_SCOPE.test("import { PORTABILITY_SCOPE as extra } from '@/lib/google-portability/consent'")).toBe(true);
    expect(CARRIES_SCOPE.test("const API = 'https://dataportability.googleapis.com/v1'")).toBe(false);
    expect(CARRIES_SCOPE.test("const DOMAIN = 'dataportability.googleapis.com'")).toBe(false);
  });

  it('is looked for where the addresses are built', () => {
    for (const name of ['lib/youtube/google.ts', 'lib/auth/google-sign-in.ts']) expect(sources, name).toContain(join(APP, 'src', ...name.split('/')));
  });
});
