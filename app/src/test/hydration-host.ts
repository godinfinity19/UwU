import { createRequire } from 'node:module';

import type { ReactNode } from 'react';

/**
 * Hydration by the React that Next runs, over a stand-in document: the repo has no DOM library, and where React stands
 * in the server's page while a part of it is late shows only in React's own walk (ISSUES W-309).
 *
 *     expect(await hydrate(<main>{late(<h1 />)}</main>, 'main', 'h1')).toEqual([])
 */
class StandInNode {
  readonly tagName: string;
  readonly attributes: readonly never[] = [];
  readonly namespaceURI = 'http://www.w3.org/1999/xhtml';
  readonly style = {};
  parentNode: StandInNode | null = null;
  private children: StandInNode[] = [];

  constructor(
    readonly ownerDocument: StandInNode | null,
    readonly nodeName: string,
    readonly nodeType = 1,
  ) {
    this.tagName = nodeName;
  }

  get firstChild(): StandInNode | null {
    return this.children[0] ?? null;
  }
  get lastChild(): StandInNode | null {
    return this.children.at(-1) ?? null;
  }
  get nextSibling(): StandInNode | null {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get textContent(): string {
    return '';
  }
  set textContent(_: string) {
    this.children = [];
  }

  appendChild(child: StandInNode): StandInNode {
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: StandInNode): StandInNode {
    this.children = this.children.filter((one) => one !== child);
    child.parentNode = null;
    return child;
  }
  createElement(name: string): StandInNode {
    return new StandInNode(this, name.toUpperCase());
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  setAttribute(): void {}
  removeAttribute(): void {}
  hasAttribute(): boolean {
    return false;
  }
  getAttribute(): null {
    return null;
  }
}

const page = new StandInNode(null, '#document', 9);
// React reads both as it loads, so they are in place before it does; every test file has a world of its own
Object.assign(globalThis, { window: globalThis, document: page, HTMLIFrameElement: class {} });

const nextRequire = createRequire(createRequire(import.meta.url).resolve('next/package.json'));
const { createElement, startTransition } = nextRequire('./dist/compiled/react') as typeof import('react');
const { hydrateRoot } = nextRequire('./dist/compiled/react-dom/client') as typeof import('react-dom/client');

/**
 * What went wrong while React took over a server's page made of these elements, each inside the one before; nothing when
 * it kept them. Started as Next starts it: in a transition, which is when React waits for a late part in place.
 */
export async function hydrate(drawn: ReactNode, ...elements: string[]): Promise<string[]> {
  const container = page.createElement('div');
  elements.reduce((at, name) => at.appendChild(page.createElement(name)), container.appendChild(page.createElement('div')));
  const wrong: string[] = [];
  await new Promise<void>((taken) => {
    startTransition(() => {
      hydrateRoot(container as unknown as Element, createElement('div', { ref: () => taken() }, drawn), {
        onRecoverableError: (error) => wrong.push(String(error)),
      });
    });
  });
  // React reports what it recovered from in the task that shows the page, after the refs
  await new Promise((next) => setImmediate(next));
  return wrong;
}

/** A part of a page whose script has not run when React first reads it, and has by React's next step. */
export function late(part: ReactNode): ReactNode {
  let script: (Promise<void> & { status?: string }) | undefined;
  const read = (): ReactNode => {
    if (script?.status === 'fulfilled') return part;
    // it starts to come only once React has asked: one that came before would not be late
    script ??= Promise.resolve();
    void script.then(() => Object.assign(script!, { status: 'fulfilled' }));
    throw script;
  };
  // what a server's payload holds for a part it cannot draw yet: a node React asks for as it reaches it
  return { $$typeof: Symbol.for('react.lazy'), _payload: { status: 'pending' }, _init: read } as unknown as ReactNode;
}
