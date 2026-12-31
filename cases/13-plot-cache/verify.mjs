import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const failures = new Set();
function check(ok, label) { if (!ok) failures.add(label); }
function exercise(open) {
  // Assigned by construction, independently of the candidate's key representation.
  const rows = [];
  for (const value of [0, -0, 1, NaN, Infinity, -Infinity, null, undefined, 'undefined', 'NaN', '0', false, '', true]) {
    rows.push(value, { axis: value });
  }
  rows.push({}, [], Array(1), Array(2), [undefined], [null], [0], [, 0], [undefined, 0],
    { 0: 0 }, { ['__proto__']: 0 }, { '': {} }, { 'a:b': 'c' }, { a: 'b:c' }, ['ref', 0]);
  const shared = { x: 2 };
  rows.push({ a: shared, b: shared }, { a: { x: 2 }, b: { x: 2 } });
  const ring = {}; ring.next = ring;
  const two = { next: {} }; two.next.next = two;
  const tail = { next: ring };
  const array = []; array.push(array);
  rows.push(ring, two, tail, array, { z: ring, a: two, s: ring }, { z: ring, a: two, s: two });
  const copies = rows.map(x => {
    const c = structuredClone(x);
    if (c && typeof c === 'object' && !Array.isArray(c)) {
      for (const k of Object.keys(c).reverse()) {
        const desc = Object.getOwnPropertyDescriptor(c, k);
        delete c[k]; Object.defineProperty(c, k, desc);
      }
    }
    return c;
  });
  const calls = [];
  let expected;
  const draw = open(input => { calls.push(input); return expected; });
  for (const [round, batch] of [rows, copies, rows].entries()) {
    for (const [i, input] of batch.entries()) {
      expected = `render:${i}`;
      try {
        check(draw(input) === expected, `incorrect frame ${i}`);
        check(calls.length === (round === 0 ? i + 1 : rows.length), 'wrong compile count');
      } catch (e) { failures.add(`frame ${i}: ${e}`); }
    }
  }
  check(calls.length === rows.length, 'missed equivalent graph');
  const job = { mode: 1, axis: [1] };
  let builds = 0;
  const edit = open(x => { builds++; return x.axis[0]; });
  check(edit(job) === 1, 'initial');
  job.axis[0] = 7;
  check(edit(job) === 7, 'changed child');
  job.axis[0] = 1;
  check(edit(job) === 1 && builds === 2, 'restore old frame');
  let attempts = 0;
  const issue = new Error('offline');
  const retry = open(() => { if (++attempts === 1) throw issue; return undefined; });
  let thrown;
  try { retry({}); } catch (e) { thrown = e; }
  check(thrown === issue && retry({}) === undefined && retry({}) === undefined && attempts === 2, 'retry or undefined');
}
try { exercise((await import(pathToFileURL(resolve(process.argv[2] ?? 'src/session.mjs')))).open); }
catch (e) { failures.add(String(e)); }
console.log(JSON.stringify({ pass: !failures.size, failures: [...failures] }));
process.exitCode = failures.size ? 1 : 0;
