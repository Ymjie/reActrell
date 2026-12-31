/** Independent, opt-in building blocks. No project state, model calls or I/O. */
import { isDeepStrictEqual } from 'node:util';
import { serialize } from 'node:v8';

function budget(limit) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('limit must be a positive integer');
}

/** Remove increasingly small contiguous chunks, without reordering the survivors. */
export function* deletions(value) {
  if (typeof value !== 'string' && !Array.isArray(value)) return;
  const items = [...value];
  const tails = new Set();
  for (let size = items.length; size; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let i = 0; i < items.length; i += size) {
      const end = Math.min(i + size, items.length);
      if (end === items.length) {
        if (tails.has(i)) continue;
        tails.add(i);
      }
      const smaller = [...items.slice(0, i), ...items.slice(end)];
      yield typeof value === 'string' ? smaller.join('') : smaller;
    }
  }
}

function reductionKey(input) {
  try {
    const data = serialize(input);
    if (data.length <= 65536) return data.toString('base64');
  } catch {
    // Some cloneable inputs (e.g. SharedArrayBuffer) have no usable key.
  }
}

/** A probe returns {witness: boolean, ...observations}. Reduction assumes reproducible results by default. */
export async function seek(cases, probe, { limit = 256, shrink, signal, dedupe = true } = {}) {
  budget(limit);
  let calls = 0;
  async function inspect(input) {
    signal?.throwIfAborted();
    calls++;
    const result = await probe(structuredClone(input));
    signal?.throwIfAborted();
    if (typeof result?.witness !== 'boolean') throw new TypeError('probe must return {witness: boolean, ...}');
    return result.witness ? { input: structuredClone(input), result: structuredClone(result) } : null;
  }
  for await (const input of cases) {
    if (calls === limit) return { status: 'truncated', calls };
    const first = await inspect(input);
    if (!first) continue;
    let best = first;
    if (shrink) {
      const tested = new Set();
      let skipsLeft = Math.min(limit, 1_000_000) * 16;
      const initialKey = dedupe ? reductionKey(input) : undefined;
      if (initialKey !== undefined) tested.add(initialKey);
      // Restart reduction whenever a smaller, still distinguishing input is found.
      outer: while (true) {
        for await (const smaller of shrink(structuredClone(best.input))) {
          signal?.throwIfAborted();
          const key = dedupe ? reductionKey(smaller) : undefined;
          if (key !== undefined && tested.has(key)) {
            // A custom reducer can yield repeats forever without using probe calls.
            if (skipsLeft-- === 0) return { status: 'found', calls, first, best, reduction: 'truncated' };
            continue;
          }
          if (calls === limit) return { status: 'found', calls, first, best, reduction: 'truncated' };
          if (key !== undefined) tested.add(key);
          const hit = await inspect(smaller);
          if (hit) {
            best = hit;
            continue outer;
          }
        }
        break;
      }
    }
    return { status: 'found', calls, first, best, reduction: shrink ? 'exhausted' : 'skipped' };
  }
  return { status: 'exhausted', calls };
}

/** Differential probe; equality does not imply either implementation is correct. */
export function disagreement(left, right, equal = isDeepStrictEqual) {
  return async input => {
    const a = structuredClone(await left(structuredClone(input)));
    const b = structuredClone(await right(structuredClone(input)));
    const same = await equal(a, b);
    if (typeof same !== 'boolean') throw new TypeError('equal must return a boolean');
    return { witness: !same, left: a, right: b };
  };
}

/** Find two cases indistinguishable to an upstream representation but requiring different outcomes. */
export function collision(cases, represent, expected, { limit = 4096 } = {}) {
  budget(limit);
  const seen = new Map();
  let tested = 0;
  for (const input of cases) {
    if (tested === limit) return { status: 'truncated', tested };
    tested++;
    const key = represent(structuredClone(input));
    if (!['string', 'number', 'boolean'].includes(typeof key) || (typeof key === 'number' && !Number.isFinite(key))) {
      throw new TypeError('represent must return a string, finite number or boolean');
    }
    const value = expected(structuredClone(input));
    if (value === undefined) throw new TypeError('expected returned undefined');
    const current = { input: structuredClone(input), expected: structuredClone(value) };
    const prior = seen.get(key);
    if (!prior) seen.set(key, current);
    else if (!isDeepStrictEqual(prior.expected, current.expected)) {
      return { status: 'found', tested, key, first: prior, second: current };
    }
  }
  return { status: 'exhausted', tested };
}

/** Evaluate revisions against the same inputs. Keep regressions, not just aggregate scores. */
export async function compare(cases, before, after, accepts, { limit = 256, signal } = {}) {
  budget(limit);
  const counts = { fixed: 0, regressed: 0, bothPass: 0, bothFail: 0 };
  const examples = {};
  let tested = 0;
  async function check(method, input) {
    signal?.throwIfAborted();
    const output = structuredClone(await method(structuredClone(input)));
    const ok = await accepts(structuredClone(input), structuredClone(output));
    if (typeof ok !== 'boolean') throw new TypeError('accepts must return a boolean');
    return { ok, output };
  }
  for await (const input of cases) {
    if (tested === limit) return { status: 'truncated', tested, counts, examples };
    const old = await check(before, input);
    const next = await check(after, input);
    signal?.throwIfAborted();
    const kind = old.ok ? (next.ok ? 'bothPass' : 'regressed') : (next.ok ? 'fixed' : 'bothFail');
    counts[kind]++;
    tested++;
    if (kind !== 'bothPass' && !examples[kind]) {
      examples[kind] = { input: structuredClone(input), before: old.output, after: next.output };
    }
  }
  return { status: 'exhausted', tested, counts, examples };
}

/** Rank observations by worst remaining hypothesis count, then pairs separated. */
export function distinguish(predictions) {
  if (!predictions || typeof predictions !== 'object' || Array.isArray(predictions)) {
    throw new TypeError('expected a map of hypotheses');
  }
  const rows = Object.entries(predictions);
  if (rows.length < 2) throw new TypeError('provide at least two hypotheses');
  const answers = rows.map(([, row]) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new TypeError('expected observation maps');
    return Object.keys(row).sort();
  });
  if (!answers[0].length || answers.some(keys => !isDeepStrictEqual(keys, answers[0]))) {
    throw new TypeError('all hypotheses need predictions for exactly the same observations');
  }
  const ranked = answers[0].map(observation => {
    const groups = [];
    let pairs = 0;
    for (const [i, [name, row]] of rows.entries()) {
      const value = row[observation];
      if (value === undefined) throw new TypeError('undefined prediction');
      let group = groups.find(item => isDeepStrictEqual(value, item.value));
      if (!group) {
        group = { value: structuredClone(value), hypotheses: [] };
        groups.push(group);
      }
      pairs += i - group.hypotheses.length;
      group.hypotheses.push(name);
    }
    return { observation, groups, pairs, worst: Math.max(...groups.map(g => g.hypotheses.length)) };
  });
  ranked.sort((a, b) => a.worst - b.worst || b.pairs - a.pairs);
  return { status: ranked[0].pairs ? 'distinguishable' : 'indistinguishable', ranked };
}
