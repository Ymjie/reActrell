import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const target = resolve(process.argv[2] && existsSync(process.argv[2]) && existsSync(resolve(process.argv[2], 'counter.mjs')) ? process.argv[2] : 'src/counter.mjs');
const failures = [];
let createCounter;
try {
  ({ createCounter } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof createCounter !== 'function') throw new Error('createCounter is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };

// basic cache
{
  let calls = 0;
  const c = createCounter({ load: () => ++calls });
  eq('basic 1', c.get(), 1); eq('basic 2', c.get(), 1); eq('basic stats', c.stats(), { loads: 1 });
}
// invalidate
{
  let calls = 0;
  const c = createCounter({ load: () => ++calls });
  c.get(); c.invalidate(); eq('after invalidate', c.get(), 2); eq('stats', c.stats(), { loads: 2 });
}
// reentrancy: load calls get() once during the first load
{
  let calls = 0;
  let depth = 0;
  const c = createCounter({ load: () => {
    calls++;
    if (depth === 0) { depth = 1; c.get(); depth = 0; }
    return calls;
  } });
  const outer = c.get();
  // The cached value after the first get() is the latest completed load, i.e. the inner one.
  eq('after reentrant get cached is inner', c.get(), 2);
  eq('reentrant stats', c.stats(), { loads: 2 });
  eq('outer return is a number', typeof outer, 'number');
}
// invalidate inside load
{
  let calls = 0;
  let once = false;
  const c = createCounter({ load: () => { calls++; if (!once) { once = true; c.invalidate(); } return calls; } });
  eq('invalidate inside load value', c.get(), 1);
  eq('invalidate inside load not cached', c.get(), 2);
}
// invalidate while a reentrant load is in flight: outer must not re-cache after inner invalidated
{
  let calls = 0;
  let phase = 0;
  const c = createCounter({ load: () => {
    calls++;
    if (phase === 0) { phase = 1; c.get(); c.invalidate(); phase = 2; }
    return calls;
  } });
  c.get();
  eq('after inner invalidate', c.get(), 3);
}
const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
