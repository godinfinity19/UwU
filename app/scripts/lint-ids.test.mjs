// Run with `npm run deploy:test` (app/). The lint's refusal of `useId` outside its hook (W-148), on every way a file can
// reach it: the rule names shapes of code, so a shape it misses lets the broken link back without a word.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { Linter } from 'eslint';

const RULE = 'no-restricted-syntax';
const { rules } = JSON.parse(readFileSync(new URL('../.eslintrc.json', import.meta.url), 'utf8'));

/** The lines of `code` the rule refuses. @param {string} code */
function refused(code) {
  const found = new Linter().verify(code, { parserOptions: { ecmaVersion: 2022, sourceType: 'module' }, rules: { [RULE]: rules[RULE] } });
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
