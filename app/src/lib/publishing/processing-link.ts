/**
 * Where publishing stands on the Processing page (ADR-122): the anchor its list wears, and the address the publish
 * window links to once a clip is on its way. Kept apart from both, so the window and the page read one value and
 * neither feature imports the other. Client-safe.
 */
export const PUBLISHING_ANCHOR = 'publishing';

export const PUBLISHING_ON_PROCESSING = `/runs#${PUBLISHING_ANCHOR}`;
