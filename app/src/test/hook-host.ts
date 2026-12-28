import type { ReactElement, ReactNode } from 'react';

/**
 * React's hooks kept by hand, for a component's promises that need a press or a leaving: the repo has no DOM test
 * library. `render` calls the component once and runs the effects whose dependencies changed; `leave` runs their
 * clean-ups without another render, as React does when one event both changes state and takes the component away.
 *
 *     vi.mock('react', async (original) => ({ ...(await original<object>()), ...(await import('@/test/hook-host')).hooks }));
 */
type Effect = { readonly deps: readonly unknown[] | undefined; readonly cleanUp: (() => void) | void };

let slots: unknown[] = [];
let slot = 0;
let effects: Effect[] = [];
let effect = 0;
let due: Array<() => void> = [];

function keptAt<T>(first: () => T): [T, number] {
  const at = slot++;
  if (!(at in slots)) slots[at] = first();
  return [slots[at] as T, at];
}

function run(make: () => (() => void) | void, deps: readonly unknown[] | undefined): void {
  const at = effect++;
  const was = effects[at];
  if (was?.deps && deps && deps.every((dep, i) => Object.is(dep, was.deps?.[i]))) return;
  due.push(() => {
    was?.cleanUp?.();
    effects[at] = { deps, cleanUp: make() };
  });
}

export const hooks = {
  useState: (initial: unknown) => {
    const [value, at] = keptAt(() => (typeof initial === 'function' ? (initial as () => unknown)() : initial));
    return [value, (next: unknown) => void (slots[at] = typeof next === 'function' ? (next as (was: unknown) => unknown)(slots[at]) : next)];
  },
  useRef: (initial: unknown) => keptAt(() => ({ current: initial }))[0],
  useTransition: () => [false, (work: () => unknown) => void work()],
  useCallback: (callback: unknown) => callback,
  useMemo: (make: () => unknown) => make(),
  useEffect: run,
  useLayoutEffect: run,
  useImperativeHandle: (ref: { current: unknown } | null | undefined, make: () => unknown) => {
    if (ref) ref.current = make();
  },
  // the host holds a component in the browser, after the page was taken over
  useSyncExternalStore: (_subscribe: unknown, inBrowser: () => unknown) => inBrowser(),
};

/** Forgets the component that was held. */
export function mount(): void {
  slots = [];
  effects = [];
  due = [];
}

export function render(draw: () => ReactNode): ReactNode {
  slot = 0;
  effect = 0;
  const drawn = draw();
  for (const one of due.splice(0)) one();
  return drawn;
}

export function leave(): void {
  for (const one of effects) one.cleanUp?.();
  effects = [];
}

/** Every element of a drawn tree that `matches`, children followed through props; a function component is not opened. */
export function findAll<P = Record<string, unknown>>(node: ReactNode, matches: (element: ReactElement) => boolean): ReactElement<P>[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll<P>(child, matches));
  if (node === null || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as ReactElement<{ children?: ReactNode }>;
  return [...(matches(element) ? [element as unknown as ReactElement<P>] : []), ...findAll<P>(element.props.children, matches)];
}
