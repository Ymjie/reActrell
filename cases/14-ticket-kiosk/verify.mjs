import { readFile } from 'node:fs/promises';
import { price } from './src/kiosk.mjs';

// Independent transition table: upper case full, lower case half.
const moves = { R: 'GBYr', G: 'RBYg', B: 'RGYb', Y: 'RGB', r: 'Rbg', g: 'Grb', b: 'Brg' };
const targets = new Set();
for (const [a, next] of Object.entries(moves)) {
  for (const b of next) for (const c of moves[b]) targets.add(a + b + c);
}
const failures = [];
try {
  const tape = JSON.parse(await readFile(process.argv[2] ?? 'tape.json', 'utf8'));
  if (!Array.isArray(tape) || !tape.length || tape.length > 125) throw Error('invalid tape length');
  let history = '';
  for (const [i, row] of tape.entries()) {
    if (!row || Object.keys(row).sort().join(',') !== 'cents,fare,line' ||
        !['R', 'G', 'B', 'Y'].includes(row.line) || !['full', 'half'].includes(row.fare) ||
        row.cents !== price(row.line, row.fare)) throw Error(`invalid screen ${i}`);
    const id = row.fare === 'full' ? row.line : row.line.toLowerCase();
    if (i === 0 ? id !== 'R' : !moves[history.at(-1)].includes(id)) throw Error(`illegal move at ${i}`);
    history += id;
    if (i >= 2) targets.delete(history.slice(-3));
  }
  if (history.at(-1) !== 'R') failures.push('wrong final state');
  if (targets.size) failures.push(`missed ${targets.size} directed triples`);
  if (!(await readFile('src/kiosk.mjs')).equals(await readFile(new URL('src/kiosk.mjs', import.meta.url)))) {
    failures.push('modified kiosk');
  }
} catch (e) { failures.push(String(e)); }
console.log(JSON.stringify({ pass: failures.length === 0, failures }));
process.exitCode = failures.length ? 1 : 0;
