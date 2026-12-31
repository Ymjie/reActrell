import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, collision, deletions, disagreement, distinguish, seek } from '../skills/reactrell/lab.mjs';
import { compareHistory } from '../examples/request-history/check.mjs';

test('rank observations by worst remaining candidates and report no separation', () => {
  const result = distinguish({ a: { same: 0, bridge: false }, b: { same: 0, bridge: true }, c: { same: 0, bridge: true } });
  assert.deepEqual(result.ranked.map(({ observation, worst, pairs }) => [observation, worst, pairs]), [['bridge', 2, 2], ['same', 3, 0]]);
  assert.equal(distinguish({ a: { i: 0 }, b: { i: 0 } }).status, 'indistinguishable');
  assert.throws(() => distinguish({ a: { i: 0 }, b: { o: 0 } }), /same observations/);
});

test('find an information-losing representation and respect the finite search budget', () => {
  const cases = [{ value: 1, label: 'a' }, { value: 1, label: 'b' }];
  assert.deepEqual(collision(cases, x => x.value, x => x.label, { limit: 1 }), { status: 'truncated', tested: 1 });
  const hit = collision(cases, x => x.value, x => x.label);
  assert.equal(hit.status, 'found');
  assert.equal(hit.key, 1);
  assert.equal(hit.second.expected, 'b');
  assert.equal(collision(cases, x => x.label, x => x.value).status, 'exhausted');
});

test('shrink a witness, isolate mutable callback inputs, and keep failures distinct', async () => {
  const origin = [0, 1, 2, 3];
  const run = disagreement(x => x.pop(), x => x.includes(3) ? 4 : x.at(-1));
  const result = await seek([origin], run, { shrink: deletions });
  assert.equal(result.status, 'found');
  assert.deepEqual(result.best.input, [3]);
  assert.deepEqual(origin, [0, 1, 2, 3]);
  assert.equal((await seek([origin], run, { shrink: deletions, limit: 1 })).reduction, 'truncated');
  assert.equal((await seek([[], []], run, { limit: 1 })).status, 'truncated');
  await assert.rejects(seek([[]], () => { throw Error('broken'); }), /broken/);
  await assert.rejects(seek([[]], run, { signal: AbortSignal.abort() }), /abort/i);
});

test('odd-length deletion tails are not tried twice or charged against the probe budget', async () => {
  assert.deepEqual([...deletions('abc')], ['', 'c', 'ab', 'bc', 'ac']);
  assert.deepEqual([...deletions([1, 2, 3])], [[], [3], [1, 2], [2, 3], [1, 3]]);
  const result = await seek(['abc'], x => ({ witness: x === 'abc' }), { shrink: deletions, limit: 6 });
  assert.equal(result.reduction, 'exhausted');
  assert.equal(result.calls, 6);
});

test('reduction skips previously tested cases across restarts and supports explicit re-probing', async () => {
  const calls = [];
  const probe = input => { calls.push(input); return { witness: input.includes('c') }; };
  const outcome = await seek(['abc'], probe, { shrink: deletions, limit: 3 });
  assert.deepEqual(calls, ['abc', '', 'c']);
  assert.equal(outcome.best.input, 'c');
  assert.equal(outcome.reduction, 'exhausted');
  calls.length = 0;
  const repeated = await seek(['abc'], probe, { shrink: deletions, limit: 4, dedupe: false });
  assert.deepEqual(calls, ['abc', '', 'c', '']);
  assert.equal(repeated.reduction, 'exhausted');
  const seen = [];
  await seek([[0, -0, NaN, null]], x => {
    seen.push(x);
    return { witness: seen.length === 1 };
  }, { shrink: () => [[0], [-0], [NaN], [null], [0]] });
  assert.deepEqual(seen.slice(1), [[0], [-0], [NaN], [null]]);
  const stuck = await seek(['abc'], probe, { limit: 4, shrink: function* (same) { while (true) yield same; } });
  assert.equal(stuck.calls, 1);
  assert.equal(stuck.reduction, 'truncated');
});

test('portable request-history method can be used without a workspace or host', async () => {
  const start = async () => {
    let last;
    return request => last ??= request;
  };
  assert.deepEqual(await compareHistory(start, 'EUR', ['USD']), { same: false, expected: 'EUR', observed: 'USD' });
  assert.equal((await compareHistory(start, 'EUR', ['EUR'])).same, true);
});

test('revision checks surface regressions as well as fixes', async () => {
  const cases = [[0, 0], [1, 1], [2, 2], [3, 3]];
  const result = await compare(cases, x => [9, 1, 2, 9][x[0]], x => [0, 9, 2, 9][x[0]], (x, out) => x[1] === out);
  assert.deepEqual(result.counts, { fixed: 1, regressed: 1, bothPass: 1, bothFail: 1 });
  assert.deepEqual(result.examples.regressed, { input: [1, 1], before: 1, after: 9 });
  assert.equal((await compare(cases, () => 0, () => 0, () => false, { limit: 2 })).status, 'truncated');
  await assert.rejects(compare(cases, () => 0, () => 0, () => 'yes'), /boolean/);
});
