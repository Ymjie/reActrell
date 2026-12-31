import { readFile } from 'node:fs/promises';
import { createBoard } from './src/board.mjs';

const options = { panel: ['A', 'B', 'C'], slot: [0, 1], lang: ['en', 'fr'] };
const fields = Object.keys(options);
const same = (a, b) => a && b && fields.every(f => a[f] === b[f]);
const versions = new Map();
for (const panel of options.panel) for (const slot of options.slot) for (const lang of options.lang) {
  versions.set(`static ${panel}/${slot}/${lang}`, x => same(x, { panel, slot, lang }));
}
for (const field of fields) for (const from of options[field]) {
  const isolated = (x, y) => y && fields.every(f => f === field ? x[f] !== y[f] : x[f] === y[f]);
  for (const to of options[field]) if (from !== to) {
    versions.set(`switch ${field} ${from}->${to}`, (x, y) => isolated(x, y) && y[field] === from && x[field] === to);
  }
  versions.set(`return ${field} ${from}`, (x, y, z) => same(x, z) && isolated(x, y) && x[field] === from);
}
const failures = [];
try {
  const rows = JSON.parse(await readFile(process.argv[2] ?? 'replay.json', 'utf8'));
  if (!Array.isArray(rows) || !rows.length || rows.length > 96) throw Error('expected 1..96 records');
  const display = createBoard();
  for (const [i, r] of rows.entries()) {
    if (!r || Object.keys(r).length !== 4 || !fields.every(f => options[f].includes(r[f])) || r.expect !== display(r)) {
      failures.push(`invalid query or expectation at ${i}`);
    }
  }
  if (!failures.length) for (const [name, faulty] of versions) {
    const found = rows.some((row, i) => {
      if (!faulty(row, rows[i - 1], rows[i - 2])) return false;
      const output = name.startsWith('static') ? '?' : display(rows[i - 1]);
      return output !== row.expect;
    });
    if (!found) failures.push(name);
  }
} catch (e) { failures.push(String(e)); }
console.log(JSON.stringify({ pass: !failures.length, failures }));
process.exitCode = failures.length ? 1 : 0;
