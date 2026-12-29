/**
 * Stands in for a fix React has not released. React ends every render it has finished by aborting the
 * render's own controller with an Error nobody reads. Until an Error's stack is read V8 keeps its
 * frames, one of them the `Immediate` the render ended in; and Node never unties an `Immediate` that ran
 * from the others of its turn, each of which still leads to the render it belonged to. So while many
 * pages are drawn at once each finished one holds the next, for as long as anything holds the first, and
 * a connection to the database opened for it does. That was 230 KiB a page at forty side by side, and
 * the end of the process after two minutes.
 *
 * Writing the stack out makes V8 let go of the frames, and with them of the whole row.
 *
 * The fault: https://github.com/react/react/issues/37288. Its fix: https://github.com/react/react/pull/37289.
 * Once the React inside our Next has it, `finished-renders.test.ts` turns red to say so, and this goes.
 */

/** How the words of that Error begin (React's Flight server, in the runtime of Next 15.5.31). */
const RENDER_IS_OVER = 'This render completed successfully.'

/**
 * No other Error is touched. V8 settles the words of a stack when it is first read, so reading one that
 * somebody may still change, throw or report would change what they say.
 */
function dropFrames(reason: unknown): void {
  try {
    if (reason instanceof Error && reason.message.startsWith(RENDER_IS_OVER)) void reason.stack
  } catch {
    // Whatever writes stacks here failed at one that nobody reads. The page is answered all the same.
  }
}

/** Lets go of each render as it ends. Returns what puts the former way back. */
export function letFinishedRendersGo(): () => void {
  const { abort } = AbortController.prototype
  AbortController.prototype.abort = function (this: AbortController, reason?: unknown): void {
    dropFrames(reason)
    abort.call(this, reason)
  }
  return () => {
    AbortController.prototype.abort = abort
  }
}
