import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const target = resolve(process.argv[2] && existsSync(process.argv[2]) && !existsSync(resolve(process.argv[2], 'graph.mjs')) ? process.argv[2] : 'src/graph.mjs');
const failures = [];
let findProblems;
try {
  ({ findProblems } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof findProblems !== 'function') throw new Error('findProblems is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}
const canonCycle = (cycle) => {
  const n = cycle.length;
  let best = null;
  if (n === 1) return JSON.stringify(cycle);
  for (let i = 0; i < n; i++) {
    for (const direction of [1, -1]) {
      const seq = [];
      for (let k = 0; k < n; k++) seq.push(cycle[(i + direction * k + n) % n]);
      const s = JSON.stringify(seq);
      if (best === null || s < best) best = s;
    }
  }
  return best;
};
const check = (name, edges, expectedCycles, expectedDuplicates) => {
  let got;
  try { got = findProblems(edges); } catch (error) { failures.push(`${name}: threw ${error.message}`); return; }
  if (!got || !Array.isArray(got.cycles) || !Array.isArray(got.duplicates)) { failures.push(`${name}: shape`); return; }
  const gotCycles = got.cycles.map(canonCycle).sort();
  const wantCycles = expectedCycles.map(canonCycle).sort();
  if (JSON.stringify(gotCycles) !== JSON.stringify(wantCycles)) failures.push(`${name}: cycles got ${JSON.stringify(got.cycles)} want ${JSON.stringify(expectedCycles)}`);
  if (JSON.stringify(got.duplicates) !== JSON.stringify(expectedDuplicates)) failures.push(`${name}: duplicates got ${JSON.stringify(got.duplicates)} want ${JSON.stringify(expectedDuplicates)}`);
};
check('empty', [], [], []);
check('acyclic', [['a', 'b'], ['b', 'c']], [], []);
check('self loop', [['a', 'a']], [['a']], []);
check('pair', [['a', 'b'], ['b', 'a']], [['a', 'b']], []);
check('pair reversed duplicate', [['a', 'b'], ['b', 'a'], ['b', 'a']], [['a', 'b']], [['b', 'a']]);
check('three ring', [['a', 'b'], ['b', 'c'], ['c', 'a']], [['a', 'b', 'c']], []);
check('two cycles sharing a node', [['a', 'b'], ['b', 'a'], ['a', 'c'], ['c', 'a']], [['a', 'b'], ['a', 'c']], []);
check('two disjoint cycles', [['x', 'y'], ['y', 'x'], ['p', 'q'], ['q', 'r'], ['r', 'p']], [['x', 'y'], ['p', 'q', 'r']], []);
check('figure eight', [['a', 'b'], ['b', 'a'], ['b', 'c'], ['c', 'b']], [['a', 'b'], ['b', 'c']], []);
check('duplicates order', [['a', 'b'], ['c', 'd'], ['a', 'b'], ['c', 'd'], ['a', 'b']], [], [['a', 'b'], ['c', 'd']]);
const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
