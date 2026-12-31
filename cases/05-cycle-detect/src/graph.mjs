export function findProblems(edges) {
  const seen = new Set();
  const duplicates = [];
  for (const [from, to] of edges) {
    const key = `${from}->${to}`;
    if (seen.has(key)) duplicates.push([from, to]);
    else seen.add(key);
  }
  const hasCycle = edges.some(([from, to]) => from === to);
  return { cycles: hasCycle ? [[edges.find(([from, to]) => from === to)[0]]] : [], duplicates };
}
