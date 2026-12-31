import { isDeepStrictEqual as same } from 'node:util';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { services } from './src/stages.mjs';

const failures = new Set();
const check = (ok, label) => { if (!ok) failures.add(label); };
const base = { sku: 'a|b', market: 'c', edition: 1, tags: ['blue', 'red'], copies: 2 };
const variants = [{}, { copies: 3, lang: 'en', tags: ['red', 'blue', 'blue'] },
  { sku: 'a', market: 'b|c' }, { sku: '__proto__' }, { market: 'd' }, { edition: 2 },
  { lang: '' }, { lang: 'de' }, { caption: '' }, { caption: 'null' }, { caption: 'auto' },
  { tags: ['blue,red'] }, { tags: [] }, { tags: [''] }, { tags: ['red|blue'] }];

function instrument(store, fault) {
  const api = services(store);
  const calls = [];
  const stages = {};
  for (const name of Object.keys(api)) {
    stages[name] = (...args) => {
      calls.push(name);
      if (fault === name) { fault = null; throw problem; }
      return api[name](...args);
    };
  }
  return { stages, calls };
}
const problem = new Error('temporary outage');
try {
  const original = await readFile(new URL('src/stages.mjs', import.meta.url));
  check(original.equals(await readFile('src/stages.mjs')), 'modified stages');
  const { createPrinter } = await import(pathToFileURL(resolve(process.argv[2] ?? 'src/printer.mjs')));
  for (const store of ['north', 'south']) {
    const { stages, calls } = instrument(store);
    const print = createPrinter(stages);
    const oracle = services(store);
    const items = [], pages = [], expected = [];
    for (const change of [...variants, ...variants.toReversed(), {}]) {
      const job = structuredClone({ ...base, ...change });
      const item = oracle.lookup(job), page = oracle.layout(item, job);
      // Determine equivalence using actual fresh service outputs, not the candidate's keys.
      if (!items.some(x => same(x, item))) { expected.push('lookup'); items.push(item); }
      if (!pages.some(x => same(x, page))) { expected.push('layout'); pages.push(page); }
      expected.push('stamp');
      const out = print(job);
      check(same(out, oracle.stamp(page, job.copies)), 'incorrect label after earlier jobs');
      check(same(calls, expected), 'wrong stage reuse');
      job.tags.push('after');
      check(same(out, oracle.stamp(page, job.copies)), 'input leaked into label');
      out.page.item.parts[0].text = 'edited';
      out.page.tags.push('annotated');
    }
  }
  for (const stage of ['lookup', 'layout', 'stamp']) {
    const { stages, calls } = instrument('test', stage);
    const print = createPrinter(stages);
    let error;
    try { print(structuredClone(base)); } catch (e) { error = e; }
    check(error === problem, `propagate ${stage}`);
    print(structuredClone(base));
    check(same(calls, ['lookup', 'layout', 'stamp'].flatMap(s => s === stage ? [s, s] : [s])), `retry ${stage}`);
  }
} catch (e) { failures.add(String(e)); }
console.log(JSON.stringify({ pass: !failures.size, failures: [...failures] }));
process.exitCode = failures.size ? 1 : 0;
