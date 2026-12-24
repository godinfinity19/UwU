/**
 * ── When the way picker's face turns (`source-field.tsx`) ───
 *
 * Until it is used, the closed picker shows the ways one after another. These are the rules for that, kept apart
 * from the component so each condition is tested alone.
 */

export type TurnState = {
  /** the person has used the picker */
  readonly touched: boolean;
  readonly focused: boolean;
  readonly hovered: boolean;
  readonly onScreen: boolean;
  /** the page's motion is running: false when paused, under reduced motion and while the window is hidden */
  readonly moving: boolean;
};

/** Whether the face shows the person's real choice, not a way it is passing through. */
export function restsOnChoice(state: TurnState): boolean {
  return state.touched || state.focused || !state.moving;
}

/** Whether a beat of the page's clock turns the face. Under the pointer and off screen it holds where it is. */
export function mayTurn(state: TurnState): boolean {
  return !restsOnChoice(state) && !state.hovered && state.onScreen;
}

/** The place after `at` among `count` ways, going round. */
export function nextFace(at: number, count: number): number {
  return count === 0 ? 0 : (at + 1) % count;
}
