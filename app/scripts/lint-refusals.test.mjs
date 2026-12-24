// Run with `npm run deploy:test` (app/). Two of the lint's refusals, on every way a file can reach what they refuse: each
// rule names shapes of code, so a shape it misses lets the trouble back without a word. `useId` outside its hook breaks a
// link (W-148); a set of message keys costs the type check most of a gigabyte, and the Deploy's machine has two (BUG-97).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

import { Linter } from 'eslint';

const RULE = 'no-restricted-syntax';
const PARSER = '@typescript-eslint/parser';
const { rules } = JSON.parse(readFileSync(new URL('../.eslintrc.json', import.meta.url), 'utf8'));

const linter = new Linter();
linter.defineParser(PARSER, createRequire(import.meta.url)(PARSER));

/** The lines of `code` the rule refuses. @param {string} code */
function refused(code) {
  const found = linter.verify(code, { parser: PARSER, parserOptions: { ecmaVersion: 2022, sourceType: 'module' }, rules: { [RULE]: rules[RULE] } });
  assert.ok(found.every((message) => message.ruleId === RULE), JSON.stringify(found));
  return found.map((message) => message.line);
}

describe('useId, refused by the lint', () => {
  for (const [way, code] of [
    ['imported', "import { useId } from 'react';"],
    ['imported under another name', "import { useId as nextId } from 'react';"],
    ['read from the module', "import * as React from 'react';\nReact.useId();"],
    ['read from the module by its name in brackets', "import * as React from 'react';\nReact['useId']();"],
    ['taken out of the module', "import * as React from 'react';\nconst { useId } = React;"],
    ['taken out of the module under another name', "import * as React from 'react';\nconst { useId: nextId } = React;"],
    ['handed on by another file', "export { useId } from 'react';"],
  ]) {
    it(`when ${way}`, () => {
      assert.deepEqual(refused(code), [code.split('\n').length]);
    });
  }

  it('and nothing else of React is, nor the hook that stands in for it', () => {
    assert.deepEqual(refused("import { useRef } from 'react';\nimport { useSteadyId } from '@/lib/steady-id';\nuseSteadyId();\nuseRef();"), []);
  });
});

describe('a set of message keys, refused by the lint', () => {
  for (const [way, code] of [
    ['a constant', "const KEYS: ReadonlySet<MessageKey> = new Set(['err.unexpected']);"],
    ['a parameter', 'function told(keys: ReadonlySet<MessageKey>): void {}'],
    ['a field', 'type Rules = { readonly passing: ReadonlySet<MessageKey> };'],
  ]) {
    it(`when it types ${way}`, () => {
      assert.deepEqual(refused(code), [1]);
    });
  }

  it('and neither a list of them is, nor a set of something small', () => {
    assert.deepEqual(refused("const KEYS: readonly MessageKey[] = ['err.unexpected'];\nconst KINDS: ReadonlySet<Kind> = new Set<Kind>(['limit']);"), []);
  });
});
