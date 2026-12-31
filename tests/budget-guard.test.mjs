import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import guard from '../evals/budget_guard.mjs';
import { project } from './util.mjs';

async function setup(t) {
  const marker = join(await project(t), 'budget.json');
  const env = { EVAL_MAX_TOKENS: '10', EVAL_MAX_ROUNDS: '2', EVAL_BUDGET_MARKER: marker };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  const hooks = {};
  try {
    Object.assign(process.env, env);
    guard({ on(name, handler) { hooks[name] = handler; } });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  let aborts = 0;
  const ctx = { abort() { aborts++; } };
  const emit = (hook, totalTokens, stopReason = 'toolUse', role = 'assistant') =>
    hooks[hook]({ message: { role, stopReason, usage: { totalTokens } } }, ctx);
  return { emit, aborts: () => aborts, marker: async () => JSON.parse(await readFile(marker, 'utf8')) };
}

test('an exact limit permits that round’s tools, then stops continuation', async t => {
  const run = await setup(t);
  run.emit('message_end', 4);
  run.emit('turn_end', 4);
  run.emit('message_end', 99, 'stop', 'user');
  run.emit('message_end', 6);
  assert.equal(run.aborts(), 0);
  run.emit('turn_end', 6);
  run.emit('message_end', 0, 'aborted');
  assert.equal(run.aborts(), 1);
  assert.deepEqual(await run.marker(), { loaded: true, reason: 'budget_exhausted', tokens: 10, rounds: 2 });
});

test('an overbudget reply stops before tools, while an exact-limit final answer can finish', async t => {
  const over = await setup(t);
  over.emit('message_end', 11);
  assert.equal(over.aborts(), 1);
  assert.equal((await over.marker()).reason, 'over_budget');
  const final = await setup(t);
  final.emit('message_end', 10, 'stop');
  final.emit('turn_end', 10, 'stop');
  assert.equal(final.aborts(), 0);
});

test('an unmetered successful reply does not count as zero-cost work', async t => {
  const run = await setup(t);
  run.emit('message_end', 0);
  assert.equal(run.aborts(), 1);
  assert.equal((await run.marker()).reason, 'missing_usage');
});
