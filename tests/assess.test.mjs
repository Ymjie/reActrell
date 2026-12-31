import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { assess } from '../skills/reactrell/lib/assess.mjs';
import { cliInput, repo } from './util.mjs';

const input = {
  criteria: { deadline: 'required', evidence: 'required', cost: 'tradeoff', coverage: 'tradeoff' },
  baseline: 'original',
  options: {
    original: { deadline: { status: 'pass', evidence: 'Delivery register p. 1' }, cost: { status: 'pass', evidence: 'Approved estimate A' }, coverage: { status: 'fail', evidence: 'Group C is excluded in §4' } },
    alternative: { deadline: { status: 'pass', evidence: 'Letter confirming a delivery date' }, cost: { status: 'fail', evidence: 'Estimate B exceeds target' }, coverage: { status: 'pass', evidence: 'Groups A–C in scope, §4' } },
    blocked: { deadline: { status: 'fail', evidence: 'Schedule ends after deadline' } },
    ready: { deadline: { status: 'pass', evidence: 'Delivery register p. 2' }, evidence: { status: 'pass', evidence: 'Verified attachments 1–3' } },
  },
};

test('assess distinguishes unknowns, hard blockers, gains and losses without declaring a winner', async () => {
  const result = assess(input);
  const [original, alt, blocked, ready] = result.options;
  assert.equal(original.status, 'unresolved');
  assert.deepEqual(alt.needsEvidence, ['evidence']);
  assert.deepEqual(alt.vsBaseline, { gains: ['coverage'], losses: ['cost'], unknown: ['evidence'] });
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual(blocked.blockedBy, ['deadline']);
  assert.deepEqual(blocked.needsEvidence, ['evidence']);
  assert.equal(ready.status, 'requirements-met');
  assert.equal(ready.judgments.find(row => row.criterion === 'cost').status, 'unknown');
  assert.deepEqual(await cliInput(repo, join(repo, 'skills/reactrell/run.mjs'), JSON.stringify(input), 'assess', '-'), result);
});

test('assess rejects unsupported inputs, guesses presented as evidence and unnamed baselines', () => {
  for (const bad of [null, [], { ...input, baseline: 'missing' }, { ...input, criteria: { deadline: 'maybe' } }]) {
    assert.throws(() => assess(bad));
  }
  const change = (criterion, entry) => ({ ...input, options: { ...input.options, alternative: { [criterion]: entry } } });
  assert.throws(() => assess(change('deadline', { status: 'pass' })), /need evidence/);
  assert.throws(() => assess(change('deadline', { status: 'fail', evidence: '  ' })), /need evidence/);
  assert.throws(() => assess(change('deadline', { status: 'maybe' })), /status/);
  assert.throws(() => assess(change('scoped differently', { status: 'unknown' })), /unknown criterion/);
});
