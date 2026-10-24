import { serializeJsonLd, type JsonLdDocument } from './jsonld';

/**
 * Structured data in the page. A data block, never executed — the Content
 * Security Policy's script rules do not apply to it, so it carries no nonce —
 * and the serializer escapes `<` so nothing in the copy can end the element.
 */
export function JsonLd({ data }: { data: JsonLdDocument }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
