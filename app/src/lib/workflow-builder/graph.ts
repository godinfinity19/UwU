/**
 * The order a directed graph's nodes can run in, each after every node that feeds it, or `null` when it has a cycle.
 * Nodes that are ready together go by name, so the same graph always gives the same order. Links to or from a name that
 * is not a node are passed over.
 */
export function runOrder(
  nodes: readonly string[],
  links: readonly { readonly from: string; readonly to: string }[],
): readonly string[] | null {
  const feeds = new Map<string, number>(nodes.map((node) => [node, 0]));
  const known = links.filter((link) => feeds.has(link.from) && feeds.has(link.to));
  for (const link of known) feeds.set(link.to, feeds.get(link.to)! + 1);
  const ready = [...feeds].filter(([, count]) => count === 0).map(([node]) => node).sort();
  const order: string[] = [];
  for (let node = ready.shift(); node !== undefined; node = ready.shift()) {
    order.push(node);
    for (const link of known.filter((candidate) => candidate.from === node)) {
      const left = feeds.get(link.to)! - 1;
      feeds.set(link.to, left);
      if (left === 0) ready.push(link.to);
    }
    ready.sort();
  }
  return order.length === feeds.size ? order : null;
}
