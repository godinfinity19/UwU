import type { ReactNode } from 'react';

/**
 * ── What publishing agrees to, said before the press (ADR-118) ───────────────
 *
 * A platform whose own pages a post is published under says so in one small line, in its panel and again in the
 * review: TikTok's Music Usage Confirmation and Branded Content Policy, which its content sharing guidelines ask for,
 * and YouTube's Terms of Service, which its API Services policies ask the product to link (III.A.1). The platform's
 * pages are linked, never retold, and open beside the window so the draft stays where it was.
 */

/** The line itself. */
export function Agreement({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-ink-700">{children}</p>;
}

/** A platform's own page, opened in a new tab. */
export function AgreementLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-600">
      {children}
    </a>
  );
}
