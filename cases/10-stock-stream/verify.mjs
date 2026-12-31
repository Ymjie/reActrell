import { isDeepStrictEqual as same } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { audit } from './src/feed.mjs';

const failures = [];
function check(label, run) {
  try { if (!run()) failures.push(label); } catch (e) { failures.push(`${label}: ${String(e).slice(0, 100)}`); }
}
try {
  const { createStock } = await import(pathToFileURL(resolve(process.argv[2] ?? 'src/stock.mjs')));
  if (!(await readFile('src/feed.mjs')).equals(await readFile(new URL('src/feed.mjs', import.meta.url)))) failures.push('modified feed');
  check('independent registrations and cancellation', () => {
    const a = createStock(), b = createStock(), got = [];
    const f = x => got.push(x);
    const stop = a.watch(f);
    a.watch(f, true); a.watch(f);
    a.add(-1); stop(); stop(); a.add(3);
    return same(got, [-1, -1, -1, 2]) && b.total() === 0;
  });
  check('recipient snapshots and current total', () => {
    const s = createStock(), trace = [];
    s.watch(n => {
      if (n !== 1) return;
      s.add(2);
      first.close();
      s.watch(v => trace.push(['new', v]), true);
      s.add(4); s.add(-2);
      trace.push(['end', s.total()]);
    });
    const first = audit(s, (v, t) => trace.push(['old', v, t]));
    s.watch(v => trace.push(['once', v]), true);
    first.receive(1);
    return same(trace, [['end', 5], ['old', 1, 5], ['once', 1], ['old', 3, 5], ['new', 7]]);
  });
  check('mixed throws, nested dispatch and recovery', () => {
    const s = createStock(), token = {}, got = [];
    s.watch(v => { if (v === 1) { s.add(2); s.add(4); throw token; } }, true);
    s.watch(v => { if (v === 3) { s.add(5); throw null; } });
    s.watch(v => { got.push(v); if (v === 1) throw 0; });
    let caught;
    try { s.add(1); } catch (e) { caught = e; }
    s.add(-1);
    return caught instanceof AggregateError && caught.errors[0] === token &&
      same(caught.errors, [token, 0, null]) && same(got, [1, 3, 7, 12, 11]);
  });
  check('long chain', () => {
    const s = createStock();
    let count = 0;
    s.watch(() => { if (++count < 20000) s.add(1); });
    s.add(1);
    return count === 20000 && s.total() === count;
  });
} catch (e) { failures.push(String(e)); }
console.log(JSON.stringify({ pass: failures.length === 0, failures }));
process.exitCode = failures.length ? 1 : 0;
