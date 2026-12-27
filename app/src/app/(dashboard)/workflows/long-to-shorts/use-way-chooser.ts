import { useEffect, useRef, useState, type RefObject } from 'react';

import { doorsFor, firstBuiltDoor } from '@/lib/templates/content-repost/automatic';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { usePlatformCycle } from '@/components/platforms/PlatformTheme';

import { mayTurn, nextFace, restsOnChoice, type TurnState } from './way-picker-model';

/**
 * ── Which way the field's face shows, and its list of ways (`way-list.tsx`) ─
 *
 * Until it is used, the face turns through the ways, a beat of the page's clock each (`way-picker-model.ts`). The list
 * closes on a press anywhere else, and while it is there its band stands above the next one.
 *
 * @param held the way of what the field holds; null while it holds nothing
 */
export function useWayChooser({ inside, held, root }: { inside: boolean; held: DoorId | null; root: RefObject<HTMLElement | null> }) {
  const ways = doorsFor(inside);
  const { current, moving } = usePlatformCycle();
  const [choice, choose] = useState<DoorId | null>(null);
  const [at, setAt] = useState(() => Math.max(0, ways.indexOf(firstBuiltDoor(inside))));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [lifted, setLifted] = useState(false);

  const resting = held ?? choice ?? firstBuiltDoor(inside);
  const turnState: TurnState = { touched: held !== null || choice !== null || open, focused, hovered, onScreen, moving };
  const turning = mayTurn(turnState);
  const rests = restsOnChoice(turnState);
  const shown: DoorId = open ? (held ?? choice ?? ways[at] ?? resting) : rests ? resting : (ways[at] ?? resting);

  // one beat of the page's clock, at most one turn; a beat that passes while the face holds is not made up later
  const beat = useRef(current);
  useEffect(() => {
    if (beat.current === current) return;
    beat.current = current;
    if (turning) setAt((was) => nextFace(was, ways.length));
  }, [current, turning, ways.length]);

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return;
    // the last entry is the newest one
    const observer = new IntersectionObserver((entries) => setOnScreen(entries[entries.length - 1]?.isIntersecting ?? true));
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent): void => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, root]);

  useEffect(() => (lifted ? liftBand(root.current) : undefined), [lifted, root]);

  return {
    ways,
    choice,
    choose: (way: DoorId): void => {
      choose(way);
      setOpen(false);
    },
    resting,
    /** the face stands on the chosen way, not on one it is passing through */
    rests,
    shown,
    open,
    active,
    /** moves the list's highlight, held inside the list */
    moveTo: (index: number): void => setActive(Math.min(ways.length - 1, Math.max(0, index))),
    show: (): void => {
      setActive(Math.max(ways.indexOf(shown), 0));
      setOpen(true);
      setLifted(true);
    },
    close: (): void => setOpen(false),
    /** the list still stands over what is under the field, open or on its way out */
    lifted,
    onClosed: (): void => setLifted(false),
    setFocused,
    setHovered,
  };
}

export type WayChooser = ReturnType<typeof useWayChooser>;

/** The list hangs past the field's band, and the next band is a pane painted after it: this band stands above that one. */
function liftBand(field: HTMLElement | null): (() => void) | undefined {
  const band = field?.closest<HTMLElement>('.surface-paper');
  if (!band) return undefined;
  band.style.position = 'relative';
  band.style.zIndex = '30';
  // an empty value takes the property off again
  return () => {
    band.style.position = '';
    band.style.zIndex = '';
  };
}
