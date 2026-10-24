/**
 * How many items a list in an engine's answer may hold before the answer is
 * refused (ISSUES `SEC-45`).
 *
 * An engine is an address a customer typed, so its answer is untrusted input
 * parsed by zod in a Worker whose memory other customers' requests share. zod
 * validates every element of an array and keeps an issue for each one that
 * fails — a 4 MB answer of 2,097,152 wrong elements measured 537 MB under zod 3
 * and 1 GB under zod 4, against an isolate's 128 MB. Since zod 4.6.6 an array
 * that is past its `.max()` is refused with one issue before any element is
 * read (1 issue, ~0 MB, 1 ms measured); without a `.max()` nothing changed.
 * So every array an engine answers is parsed with one of these ceilings, each
 * far above anything an engine sends us legitimately — an answer past one is
 * not a big workflow, it is not an answer.
 *
 * Plain constants, no imports: the adapters (server) and `lib/make/blueprint.ts`
 * read them alike.
 */

/** A page of workflows, runs, scenarios, organizations or teams — we ask for at most 250. */
export const MAX_LIST_ITEMS = 1_000;

/** Nodes or modules in one workflow, nested routes included — the viewer shows 200 (`MAX_GRAPH_STEPS`). */
export const MAX_WORKFLOW_STEPS = 2_000;

/** Outputs of one n8n node, or routes of one Make router. */
export const MAX_STEP_OUTPUTS = 256;

/** Steps one n8n output feeds. */
export const MAX_OUTPUT_TARGETS = 1_000;
