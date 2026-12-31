// Deterministic traversal: first visits assign ids in the same order on equivalent graphs.
function key(root) {
  const ids = new Map();
  function visit(value) {
    if (typeof value === 'number') return ['num', Object.is(value, -0) ? '-0' : String(value)];
    if (value === undefined) return ['undefined'];
    if (!value || typeof value !== 'object') return value;
    if (ids.has(value)) return ['ref', ids.get(value)];
    ids.set(value, ids.size);
    const fields = Object.keys(value).sort().map(name => [name, visit(value[name])]);
    return Array.isArray(value) ? ['list', value.length, fields] : ['record', fields];
  }
  return JSON.stringify(visit(root));
}

export function open(compile) {
  const results = new Map();
  return graph => {
    const id = key(graph);
    if (!results.has(id)) results.set(id, compile(graph));
    return results.get(id);
  };
}
