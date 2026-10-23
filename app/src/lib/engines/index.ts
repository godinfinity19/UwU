import type { AutomationEnginePort } from '@/lib/engines/port';
import { isBuiltEngine, type BuiltEngineId, type EngineId } from '@/lib/engines/registry';
import { makeEngine } from '@/lib/make/adapter';
import { n8nEngine } from '@/lib/n8n/adapter';

/**
 * The composition root for engines: the only file that knows which adapter
 * serves which id. Everything else asks `engineFor()` and talks to the port.
 *
 * The record is typed over `BuiltEngineId`, so adding an engine to the registry
 * as `built` without wiring an adapter here is a compile error — the badge and
 * the code cannot drift apart (ADR-058).
 */
const ADAPTERS: Record<BuiltEngineId, AutomationEnginePort> = {
  n8n: n8nEngine,
  make: makeEngine,
};

export function engineFor(id: EngineId): AutomationEnginePort | null {
  return isBuiltEngine(id) ? ADAPTERS[id] : null;
}

export * from '@/lib/engines/port';
export * from '@/lib/engines/registry';
