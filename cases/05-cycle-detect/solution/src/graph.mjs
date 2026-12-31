export function findProblems(edges) {
  const seenEdges = new Set();
  const duplicates = [];
  const adjacency = new Map();
  for (const [from, to] of edges) {
    const key = `${from}->${to}`;
    if (seenEdges.has(key)) {
      if (!duplicates.some(([a, b]) => a === from && b === to)) duplicates.push([from, to]);
    } else seenEdges.add(key);
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    adjacency.get(from).add(to);
  }
  const cycles = new Map();
  const canonical = (cycle) => {
    let best = null;
    const n = cycle.length;
    for (let i = 0; i < n; i++) {
      for (const direction of [1, -1]) {
        const candidate = [];
        for (let k = 0; k < n; k++) candidate.push(cycle[(i + direction * k + n) % n]);
        const key = JSON.stringify(candidate);
        if (best === null || key < best) best = key;
      }
    }
    return best;
  };
  const visit = (start, node, path, onPath) => {
    for (const next of adjacency.get(node) ?? []) {
      if (next === start) {
        const cycle = [...path];
        cycles.set(canonical(cycle), cycle);
      } else if (!onPath.has(next)) {
        onPath.add(next);
        visit(start, next, [...path, next], onPath);
        onPath.delete(next);
      }
    }
  };
  for (const start of adjacency.keys()) visit(start, start, [start], new Set([start]));
  return { cycles: [...cycles.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), duplicates };
}
