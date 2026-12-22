import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import postcss, { type AtRule, type ChildNode, type Container, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

/**
 * A material that blurs what is behind it has to be named in three places beside its own rule: the reveals' list
 * of glass, which hands a reveal's fade to its panes instead of the box around them (ADR-089: a pane under a box
 * that fades blurs nothing), and the two fallbacks. A material missing from the reveals' list left every
 * Long to Shorts pane flat and pale while its page arrived (`ME-127`); the UI gate caught it only at the Deploy.
 */
const CSS = readFileSync(fileURLToPath(new URL('./globals.css', import.meta.url)), 'utf8');
const ROOT = postcss.parse(CSS);

const SIMPLE_CLASS = /^\.[a-z][a-z0-9-]*$/;

function isAtRule(node: { type: string }): node is AtRule {
  return node.type === 'atrule';
}

/** The at-rule a node sits in, if it is one of the two fallbacks. */
function fallbackOf(node: ChildNode | Container): 'no-blur-support' | 'less-transparency' | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!isAtRule(parent)) continue;
    if (parent.name === 'supports' && parent.params.trim().startsWith('not')) return 'no-blur-support';
    if (parent.name === 'media' && parent.params.includes('prefers-reduced-transparency')) return 'less-transparency';
  }
  return null;
}

function blurs(rule: Rule): boolean {
  return (rule.nodes ?? []).some(
    (node) => node.type === 'decl' && /(^|-)backdrop-filter$/.test(node.prop) && node.value.trim() !== 'none',
  );
}

/** Every class whose own rule blurs what is behind it, outside the fallbacks. */
function materialsThatBlur(): Set<string> {
  const found = new Set<string>();
  ROOT.walkRules((rule) => {
    if (fallbackOf(rule) || !blurs(rule)) return;
    for (const selector of rule.selectors) if (SIMPLE_CLASS.test(selector.trim())) found.add(selector.trim());
  });
  return found;
}

/** Each list of glass the reveals' two rules spell out (`:is(.card, …)`), as written. */
function revealGlassLists(): string[][] {
  const lists: string[][] = [];
  ROOT.walkRules((rule) => {
    if (!rule.selector.includes('[data-reveal]')) return;
    for (const match of rule.selector.matchAll(/:is\((\.card[^)]*)\)/g)) {
      lists.push(match[1]!.split(',').map((part) => part.trim()));
    }
  });
  return lists;
}

/** The classes a fallback names, in any of its rules. */
function namedIn(fallback: 'no-blur-support' | 'less-transparency', onlyWhere?: (rule: Rule) => boolean): Set<string> {
  const named = new Set<string>();
  ROOT.walkRules((rule) => {
    if (fallbackOf(rule) !== fallback || (onlyWhere && !onlyWhere(rule))) return;
    for (const selector of rule.selectors) if (SIMPLE_CLASS.test(selector.trim())) named.add(selector.trim());
  });
  return named;
}

describe('the glass materials in globals.css', () => {
  it('finds the materials that blur, so the checks below have something to hold', () => {
    const materials = materialsThatBlur();
    for (const known of ['.card', '.glass', '.surface-card', '.surface-chrome', '.surface-sidenav', '.sheet', '.surface-paper']) {
      expect(materials, known).toContain(known);
    }
  });

  it('spells the reveals’ list of glass the same in every place it is written', () => {
    const lists = revealGlassLists();
    expect(lists.length).toBeGreaterThanOrEqual(2);
    for (const list of lists) expect(list).toEqual(lists[0]);
  });

  it('names every material that blurs in the reveals’ list, so a reveal fades its panes, not the box around them (ADR-089)', () => {
    const list = new Set(revealGlassLists()[0]);
    const missing = [...materialsThatBlur()].filter((material) => !list.has(material));
    expect(missing).toEqual([]);
  });

  it('takes the blur off every material that blurs when the reader asks for less transparency', () => {
    const unblurred = namedIn('less-transparency', (rule) =>
      (rule.nodes ?? []).some((node) => node.type === 'decl' && /(^|-)backdrop-filter$/.test(node.prop) && node.value.trim() === 'none'),
    );
    const missing = [...materialsThatBlur()].filter((material) => !unblurred.has(material));
    expect(missing).toEqual([]);
  });

  it('gives every material that blurs a fill of its own where the browser cannot blur', () => {
    const filled = namedIn('no-blur-support');
    const missing = [...materialsThatBlur()].filter((material) => !filled.has(material));
    expect(missing).toEqual([]);
  });
});

/** What a rule for every element (`*`) says under reduced motion, by property. */
function reducedMotionClamp(): Map<string, string> {
  const said = new Map<string, string>();
  ROOT.walkAtRules('media', (media) => {
    if (media.params.trim() !== '(prefers-reduced-motion: reduce)') return;
    media.walkRules((rule) => {
      if (rule.selectors.includes('*')) rule.walkDecls((decl) => void said.set(decl.prop, `${decl.value}${decl.important ? ' !important' : ''}`));
    });
  });
  return said;
}

describe('reduced motion in globals.css', () => {
  it('starts no transition at all: one of any length, on every element, hands an inherited visibility down a level a frame, and focus given to a button on the way is lost (`BUG-75`)', () => {
    expect(reducedMotionClamp().get('transition-duration')).toBe('0s !important');
  });

  it('ends every animation at once, and still ends it: a part that waits for the end of its drawing hears it', () => {
    expect(reducedMotionClamp().get('animation-duration')).toBe('0.01ms !important');
    expect(reducedMotionClamp().get('animation-iteration-count')).toBe('1 !important');
  });
});
