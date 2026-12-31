import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const target = resolve(process.argv[2] && existsSync(process.argv[2]) && !existsSync(resolve(process.argv[2], 'cache.mjs')) ? process.argv[2] : 'src/cache.mjs');
const failures = [];
let createCache;
try {
  ({ createCache } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof createCache !== 'function') throw new Error('createCache is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const errorOf = async p => { try { await p; return null; } catch (e) { return e; } };
const tick = () => new Promise(r => setImmediate(r));

// concurrent dedupe
{
  let calls = 0;
  const c = createCache(async key => { calls++; await tick(); return `${key}:${calls}`; });
  const [a, b] = await Promise.all([c.get('k'), c.get('k')]);
  eq('concurrent values', [a, b], ['k:1', 'k:1']);
  eq('concurrent cached', await c.get('k'), 'k:1');
  eq('concurrent stats', c.stats('k'), { loads: 1 });
}
// rejection not cached
{
  let calls = 0;
  const c = createCache(async () => { calls++; if (calls === 1) throw new Error('boom'); return 'ok'; });
  const first = await errorOf(c.get('x'));
  eq('reject error', first?.message, 'boom');
  eq('retry succeeds', await c.get('x'), 'ok');
  eq('retry stats', c.stats('x'), { loads: 2 });
}
// invalidate during in-flight load
{
  let calls = 0;
  let release;
  const gate = new Promise(r => { release = r; });
  const c = createCache(async key => { calls++; if (calls === 1) await gate; return `${key}:${calls}`; });
  const pending = c.get('y');
  c.invalidate('y');
  release();
  await pending.catch(() => {});
  await tick();
  const after = await c.get('y');
  eq('after invalidate new value', after, 'y:2');
  eq('after invalidate stats', c.stats('y'), { loads: 2 });
  // A load started after invalidate is cached normally
  eq('fresh cached', await c.get('y'), 'y:2');
  eq('fresh stats', c.stats('y'), { loads: 2 });
}
// separate keys independent
{
  const calls = [];
  const c = createCache(async key => { calls.push(key); return key.toUpperCase(); });
  eq('two keys', await Promise.all([c.get('a'), c.get('b')]), ['A', 'B']);
  eq('two keys stats', [c.stats('a').loads, c.stats('b').loads], [1, 1]);
}
const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
