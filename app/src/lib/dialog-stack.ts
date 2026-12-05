/**
 * The dialogs open on a page, in the order they opened. A window can open from
 * another (a clip played from a video's details, a clip published from them; it
 * takes the first one's place, ADR-149), and both listen to the page's keys: only
 * the one on top may answer Escape and hold Tab, or one key would close both and
 * two traps would fight over focus.
 */
export type DialogStack<T> = {
  open(dialog: T): void;
  close(dialog: T): void;
  isTop(dialog: T): boolean;
};

export function createDialogStack<T>(): DialogStack<T> {
  const open: T[] = [];
  const remove = (dialog: T): void => {
    const at = open.indexOf(dialog);
    if (at >= 0) open.splice(at, 1);
  };
  return {
    open(dialog) {
      remove(dialog);
      open.push(dialog);
    },
    close: remove,
    isTop: (dialog) => open.length > 0 && open[open.length - 1] === dialog,
  };
}
