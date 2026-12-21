/**
 * The request key a create-organization dialog sends with a press (ADR-194, W-246). The database makes one
 * organization for each key and answers a key it has seen with the organization that key made, so a press that sends
 * what an earlier press of this dialog sent sends that press's key, and a press for another name or address sends a
 * new one: a changed request is another request, and a key the database has seen asking for another name is refused.
 * `sent` is the dialog's own, from its opening to its closing.
 */
export function requestKeyFor(
  sent: Map<string, string>,
  form: FormData,
  newKey: () => string = () => crypto.randomUUID(),
): string {
  const fields = JSON.stringify([form.get('name'), form.get('slug')]);
  const key = sent.get(fields) ?? newKey();
  sent.set(fields, key);
  return key;
}
