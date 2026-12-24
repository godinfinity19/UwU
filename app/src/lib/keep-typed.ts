/**
 * A form's ref: a refusal leaves what the person typed where it was.
 *
 * React empties a form once the function in its `action` has settled, whatever that function answered, so one wrong
 * letter in a password took the e-mail with it (ISSUES `BUG-76`). It calls `form.reset()` while it commits, when none
 * of its own events are heard (an `onReset` never runs), so the listener is the browser's own.
 *
 * A success still empties the form, and the form says it had one: `<form ref={keepTyped} data-done={state?.ok}>`.
 * A form that waits outside React's transitions (`onSubmit` over `useWork`) is never emptied and needs none of this.
 */
export function keepTyped(form: HTMLFormElement): () => void {
  const keep = (event: Event): void => {
    if (form.dataset.done !== 'true') event.preventDefault();
  };
  form.addEventListener('reset', keep);
  return () => form.removeEventListener('reset', keep);
}
