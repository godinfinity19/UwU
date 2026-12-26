import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

/**
 * The one rule that lets a managed server's agent ask its host for anything (`runtime/agent/deploy/50-uwu-agent.rules`),
 * run as polkit runs it: a function polkit calls with who asks and for what. The same crate's `tests/systemd.rs` holds
 * the names in it to what the agent really asks for. No polkit runs here.
 */

const RULE = readFileSync(fileURLToPath(new URL('../../../../runtime/agent/deploy/50-uwu-agent.rules', import.meta.url)), 'utf8');

type Rule = (action: { id: string; lookup: (key: string) => string | undefined }, subject: { user: string }) => string | null;

function rule(): Rule {
  const rules: Rule[] = [];
  const Result = { YES: 'yes', NO: 'no', NOT_HANDLED: null };
  runInContext(RULE, createContext({ polkit: { Result, addRule: (added: Rule) => rules.push(added) } }));
  const [only] = rules;
  if (!only || rules.length !== 1) throw new Error(`${rules.length} rules`);
  return only;
}

const MANAGE = 'org.freedesktop.systemd1.manage-units';

function asked(verb: string | undefined, unit: string | undefined, id = MANAGE, user = 'uwu-agent'): string | null {
  const details: Record<string, string | undefined> = { verb, unit };
  return rule()({ id, lookup: (key) => details[key] }, { user });
}

const COMPONENTS = ['engine', 'media', 'vault-runtime'];

describe('what the agent may ask its host', () => {
  it.each(COMPONENTS)('to bring the images of %s, to install it, to have it take what differs and to restart it', (component) => {
    expect(asked('start', `uwu-fetch@${component}.service`)).toBe('yes');
    expect(asked('start', `uwu-install@${component}.service`)).toBe('yes');
    expect(asked('reload-or-restart', `uwu-component@${component}.service`)).toBe('yes');
    expect(asked('restart', `uwu-component@${component}.service`)).toBe('yes');
  });

  it.each([
    ['another verb of its units', 'stop', 'uwu-component@engine.service'],
    ['a component started past its restart', 'start', 'uwu-component@engine.service'],
    ['an installer run by another verb', 'restart', 'uwu-install@engine.service'],
    ['a fetch stopped on its way', 'stop', 'uwu-fetch@engine.service'],
    ['a unit of the host by the verb of its components', 'reload-or-restart', 'docker.service'],
    ['a component there is not', 'start', 'uwu-install@proxy.service'],
    ['images of a component there is not', 'start', 'uwu-fetch@proxy.service'],
    ['a name that only begins like one of them', 'start', 'uwu-install@engine.service.d'],
    ['a unit of the host', 'restart', 'ssh.service'],
    ['a unit made on the spot', 'start', 'run-u1.service'],
    ['nothing named', undefined, undefined],
  ])('and not %s', (_name, verb, unit) => {
    expect(asked(verb, unit)).toBe('no');
  });

  it('nor anything else polkit guards, by the same words', () => {
    for (const id of ['org.freedesktop.systemd1.manage-unit-files', 'org.freedesktop.systemd1.reload-daemon', 'org.freedesktop.login1.reboot']) {
      expect(asked('start', 'uwu-install@engine.service', id)).toBe('no');
    }
  });

  it('and nobody else on the host is told anything by it', () => {
    expect(asked('start', 'uwu-install@engine.service', MANAGE, 'n8n')).toBeNull();
  });
});
