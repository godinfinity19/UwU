/** The pages the preview can show — plain data, importable from the server page. */
export const PREVIEW_PAGE_IDS = ['overview', 'engines', 'workflows', 'runs', 'servers', 'billing', 'team', 'settings', 'account', 'password', 'help', 'workflow'] as const;
export type PreviewPage = (typeof PREVIEW_PAGE_IDS)[number];

export function isPreviewPage(value: string): value is PreviewPage {
  return (PREVIEW_PAGE_IDS as readonly string[]).includes(value);
}
