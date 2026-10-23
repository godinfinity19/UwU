import {
  MAX_GRAPH_STEPS,
  type EngineWorkflowGraph,
  type EngineWorkflowLink,
  type EngineWorkflowStep,
} from '@/lib/engines/port';

/**
 * ── Building a workflow's shape ──────────────────────────────────────────────
 *
 * What every adapter does after it has read a workflow in its engine's own
 * format: keep the steps and links inside the bounds the port promises, and
 * put an engine's identifiers into words. Pure — no network, no zod — so each
 * rule is tested on its own.
 */

/** The longest step name a graph carries — a label, never a paragraph. */
const LABEL_LIMIT = 120;

/** Links per step a graph keeps at most: a busy step has a handful; thousands is not a workflow. */
const LINKS_PER_STEP = 4;

/** `text` on one line, at most `LABEL_LIMIT` characters (plus an ellipsis). */
export function clipLabel(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > LABEL_LIMIT ? `${line.slice(0, LABEL_LIMIT)}…` : line;
}

/**
 * Steps and links as an adapter read them → the graph the port returns: the
 * first `MAX_GRAPH_STEPS` distinct steps, and only the links whose two ends
 * are both kept, without repeats. `truncated` says that something was left out.
 */
export function boundedGraph(steps: readonly EngineWorkflowStep[], links: readonly EngineWorkflowLink[]): EngineWorkflowGraph {
  const seen = new Set<string>();
  const kept: EngineWorkflowStep[] = [];
  for (const step of steps) {
    if (seen.has(step.id)) continue;
    seen.add(step.id);
    if (kept.length < MAX_GRAPH_STEPS) kept.push(step);
  }

  const ids = new Set(kept.map((step) => step.id));
  const linkKeys = new Set<string>();
  const keptLinks: EngineWorkflowLink[] = [];
  let droppedLinks = false;
  for (const link of links) {
    if (!ids.has(link.from) || !ids.has(link.to)) continue;
    const key = JSON.stringify([link.from, link.to, link.kind, link.way]);
    if (linkKeys.has(key)) continue;
    linkKeys.add(key);
    if (keptLinks.length >= kept.length * LINKS_PER_STEP) {
      droppedLinks = true;
      break;
    }
    keptLinks.push(link);
  }

  return { steps: kept, links: keptLinks, truncated: seen.size > kept.length || droppedLinks };
}

/** Letters an engine writes in lower or camel case that a person reads as capitals. */
const ACRONYMS = new Map<string, string>([
  ['ai', 'AI'],
  ['api', 'API'],
  ['aws', 'AWS'],
  ['crm', 'CRM'],
  ['csv', 'CSV'],
  ['ftp', 'FTP'],
  ['html', 'HTML'],
  ['http', 'HTTP'],
  ['id', 'ID'],
  ['imap', 'IMAP'],
  ['json', 'JSON'],
  ['jwt', 'JWT'],
  ['llm', 'LLM'],
  ['lm', 'LM'],
  ['mcp', 'MCP'],
  ['ocr', 'OCR'],
  ['pdf', 'PDF'],
  ['rss', 'RSS'],
  ['s3', 'S3'],
  ['sftp', 'SFTP'],
  ['smtp', 'SMTP'],
  ['sms', 'SMS'],
  ['sql', 'SQL'],
  ['ssh', 'SSH'],
  ['url', 'URL'],
  ['xml', 'XML'],
]);

/**
 * An engine identifier in words: `googleSheets`, `google-sheets` and
 * `GoogleSheets` → "Google Sheets"; `httpRequest` → "HTTP Request";
 * `ActionSendDataAPIKeyAuth` → "Action Send Data API Key Auth". A reading
 * aid where an engine has no display name to hand us — the engines' own names
 * for well-known steps are their adapters' to keep.
 */
export function humanize(identifier: string): string {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.-]+/)
    .filter((word) => word.length > 0)
    .map((word) => ACRONYMS.get(word.toLowerCase()) ?? `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}
