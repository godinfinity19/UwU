/** The pages the preview can show — plain data, importable from the server page. */
export const PREVIEW_PAGE_IDS = ['overview', 'engines', 'workflows', 'publishing', 'runs', 'servers', 'billing', 'billing-rights', 'team', 'settings', 'account', 'password', 'help', 'workflow', 'progress', 'clips', 'writer', 'channel-videos', 'automation', 'history', 'insights', 'platform'] as const;
export type PreviewPage = (typeof PREVIEW_PAGE_IDS)[number];

/** The platform page is a server component with server-only words (ADR-087), so the server page renders it, not the client body below. */
export type ClientPreviewPage = Exclude<PreviewPage, 'platform'>;

export function isPreviewPage(value: string): value is PreviewPage {
  return (PREVIEW_PAGE_IDS as readonly string[]).includes(value);
}
