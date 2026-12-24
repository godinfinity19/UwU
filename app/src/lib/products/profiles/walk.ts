/** One member somewhere inside a JSON value: where it is, by names and positions, the name it is held under, and itself. */
export type Held = { readonly path: readonly (string | number)[]; readonly value: unknown };

/** A JSON value and everything inside it, outermost first. */
export function* everyMember(value: unknown, path: readonly (string | number)[] = []): Generator<Held> {
  yield { path, value };
  if (Array.isArray(value)) {
    for (const [index, member] of value.entries()) yield* everyMember(member, [...path, index]);
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, member] of Object.entries(value)) yield* everyMember(member, [...path, name]);
  }
}
