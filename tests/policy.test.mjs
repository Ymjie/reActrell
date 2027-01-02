import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { card, rank } from '../skills/reactrell/lib/match.mjs';
import { checkKey, Request } from '../skills/reactrell/lib/request.mjs';
import { Workshop } from '../skills/reactrell/lib/workspace.mjs';
import { replay } from '../evals/replay.mjs';
import { HINT_BYTES } from '../skills/reactrell/lib/policy.mjs';
import { cli, cliInput, project, repo } from './util.mjs';

const record = (name, fields) => ({ ref: `${name}@1`, card: card({ summary: name, ...fields }) });
const guide = name => ({ read: true, path: `.actrell/history/${name}/1/files/README.md` });
const failure = { failed: true, diagnostic: ['Locale mismatch: private output'] };
const edit = { path: 'src/private.js', wrote: true };
const read = { path: edit.path, read: true };

test('replay is deterministic, exposes misses and counts the size of extra context, not model usage', async () => {
  const traces = JSON.parse(await readFile(join(repo, 'evals/replay.json')));
  const results = traces.map(replay);
  assert.deepEqual(traces.map(replay), results);
  const [late, opened, limit, deferred, manual] = results;
  assert.equal(late.current.timeline[1].reasons.reserved, 1);
  assert.deepEqual(deferred.eager.timeline[2].missed, ['locale@1']);
  assert.deepEqual(deferred.current.timeline[2].shown, ['locale@1']);
  assert.deepEqual(deferred.current.timeline[3].shown, []);
  assert.deepEqual(manual.current.timeline[1].shown, ['floor@1']);
  assert.deepEqual(manual.current.timeline[2].shown, []);
  assert.deepEqual(late.eager.timeline[2].missed, ['locale@1']);
  assert.deepEqual(late.current.timeline[2].shown, ['locale@1']);
  assert.equal(late.eager.promptHints, 3);
  assert.equal(late.current.promptHints, 2);
  assert.equal(late.current.hints, 3);
  assert.equal(late.eager.notes, 0);
  assert.equal(late.current.notes, 0);
  assert.equal(late.current.stop.reason, 'last-batch-failed');
  assert.equal(opened.eager.hintsAfterRead, 1);
  assert.equal(opened.current.hintsAfterRead, 0);
  assert.equal(opened.current.bytes, 0);
  assert.equal(limit.eager.missedUpdates, 1);
  assert.equal(limit.current.missedUpdates, 0);
  assert.ok(limit.current.estimatedTokens > limit.eager.estimatedTokens);
  const counter = structuredClone(traces[2]);
  counter.cards['floor@1'].contradicts = counter.cards['floor@1'].limits;
  delete counter.cards['floor@1'].limits;
  assert.equal(replay(counter).eager.unqualifiedContradictions, 1);
  assert.equal(replay(counter).current.unqualifiedContradictions, 0);
});

test('diagnostics outrank a stronger path match, even with parallel tools and a full prompt shortlist', () => {
  const records = ['a', 'b', 'c'].map(name => record(name, { on: ['quote'], paths: ['src/**', 'src/*.js'] }));
  records.push(record('locale', { errors: ['Locale mismatch'] }));
  assert.equal(rank(records, { text: 'quote', automatic: true }).length, 3);
  const req = new Request(records);
  assert.equal(req.start('quote').hits.length, 2);
  req.observe(read);
  req.observe(failure);
  assert.deepEqual(req.flush().hits.map(h => h.ref), ['locale@1']);
  assert.equal(req.observe(guide('locale')).afterHint, true);
  assert.doesNotMatch(JSON.stringify(req.state), /src|private|quote|Locale/);
});

test('a dormant unrelated diagnostic does not block the last tool-only lead', () => {
  const initial = ['a', 'b'].map(name => record(name, { on: ['quote'] }));
  const scope = record('scope', { paths: ['src/**'] });
  const unrelated = record('unrelated', { errors: ['OtherProjectError'] });
  const req = new Request([...initial, scope, unrelated]);
  assert.equal(req.start('quote').usage.length, 2);
  req.observe(read);
  assert.deepEqual(req.flush().usage.map(hit => hit.ref), ['scope@1']);
  req.observe({ failed: true, diagnostic: ['OtherProjectError'] });
  assert.deepEqual(req.flush().usage, []);
  assert.equal(req.explanation.decisions.at(-1).budget, 1);
});

test('rendered candidates stay within the byte cap without separating an old claim from a correction', () => {
  const long = { summary: 'я'.repeat(180), avoid: '界'.repeat(160) };
  const phrase = '字'.repeat(119);
  const records = [record('a', { ...long, on: [phrase] }), record('b', { ...long, on: [phrase] }),
    record('c', { ...long, on: [phrase] }), record('d', { ...long, contradicts: ['c@1'] })];
  const req = new Request(records);
  const full = req.start(phrase);
  assert.ok(Buffer.byteLength(full.text) <= HINT_BYTES);
  assert.deepEqual(full.usage.map(({ ref }) => ref), ['a@1', 'b@1']);
  req.observe(guide('c'));
  const corrected = req.flush();
  assert.deepEqual(corrected.usage.map(({ ref }) => ref), ['d@1']);
  assert.match(corrected.text, /contradicts c@1/);
});

test('a read cancels pending suggestions, not unrelated attachments or a different revision', () => {
  const req = new Request(['a', 'b', 'c'].map(name => record(name, { paths: ['src/**'] })));
  req.observe(read);
  assert.equal(req.observe(guide('a')).afterHint, false);
  assert.equal(req.observe({ ...guide('b'), path: guide('b').path.replace('README.md', 'file.js') }), undefined);
  req.observe({ ...guide('c'), path: guide('c').path.replace('/1/', '/2/') });
  assert.deepEqual(req.flush().hits.map(h => h.ref), ['b@1', 'c@1']);
});

test('same-failure-after-edit needs a matching nonempty diagnostic separated by a successful project edit', () => {
  const records = [record('rethink', { when: ['same-failure-after-edit'] }), record('locale', { errors: ['Locale mismatch'] })];
  const check = checkKey('test', 'npm test -- locale');
  const other = checkKey('test', 'npm test -- other');
  const fail = (line, extra = {}) => ({ failed: true, diagnostic: [`Locale mismatch: private output ${line}`], check, ...extra });
  const hasRetry = (req, ...tools) => {
    tools.forEach(tool => req.observe(tool));
    req.finishBatch();
    return req.flush().usage.some(({ ref }) => ref === 'rethink@1');
  };
  for (const middle of [read, { ...edit, failed: true }, { ...edit, path: '.actrell/drafts/card' }, edit]) {
    const req = new Request(records);
    assert.equal(hasRetry(req, fail(10)), false);
    assert.equal(hasRetry(req, middle), false);
    assert.equal(hasRetry(req, fail(11, { check: other })), false);
    assert.equal(hasRetry(req, fail(12)), middle === edit);
    assert.doesNotMatch(JSON.stringify(req.state), /npm test|private output|Locale mismatch/);
  }
  for (const middle of [undefined, other, check]) {
    const req = new Request(records);
    hasRetry(req, fail(10), edit);
    assert.equal(hasRetry(req, fail(11)), false, 'parallel edit is not a causal edge');
    hasRetry(req, edit);
    if (middle) hasRetry(req, { check: middle });
    assert.equal(hasRetry(req, fail(12, { check: middle === undefined ? undefined : check })), middle === other);
  }
  const req = new Request(records);
  hasRetry(req, fail(10, { callId: 'one' }));
  hasRetry(req, edit);
  assert.equal(hasRetry(req, fail(11, { callId: 'one' })), false);
  assert.equal(hasRetry(req, fail(11, { callId: 'two' })), true);
});

test('corrections are explicit, verified, revision-pinned, reversible and never replace history', async t => {
  const root = await project(t);
  const run = join(repo, 'skills/reactrell/run.mjs');
  const w = new Workshop(root);
  const old = await w.keep('coverage', 'Original text', { summary: 'Repeat three times', on: ['acceptance replay'] });
  const need = await w.keep('gap', 'Open', { kind: 'need', summary: 'What is the minimum?' });
  const keep = (...flags) => cliInput(root, run, 'New evidence', 'keep', 'floor', '--summary', 'Once if deterministic', ...flags);
  await assert.rejects(keep('--limits', 'coverage'), /name@revision/);
  await assert.rejects(keep('--refines', 'absent@1'), /No such revision/);
  await assert.rejects(keep('--resolves', old.ref), /expects a need/);
  await assert.rejects(keep('--need', '--resolves', need.ref), /Only a method/);
  const result = await keep('--limits', old.ref, '--resolves', need.ref, '--not-on', 'intermittent', '--not-when', 'after-failure');
  const find = async (...args) => (await cli(root, run, 'find', ...args)).matches[0];
  const hit = await find('acceptance replay', '--auto');
  assert.equal(hit.updates[0].ref, result.ref);
  assert.equal(hit.updates[0].relation, 'limits');
  assert.equal((await find('acceptance replay intermittent', '--auto')).updates, undefined);
  assert.equal((await find('acceptance replay', '--auto', '--when', 'after-failure')).updates, undefined);
  const gap = await w.show(need.ref);
  assert.equal(gap.updates[0].relation, 'resolves');
  assert.equal(gap.active, true);
  assert.deepEqual(gap.referencedBy, [result.ref]);
  await w.hints(result.ref, true);
  assert.equal((await find('acceptance replay', '--auto')).updates, undefined);
  assert.equal((await find('acceptance replay')).updates[0].ref, result.ref);
  const next = await cli(root, run, 'new', 'floor', '--from', result.ref, '--clear', 'limits', '--contradicts', old.ref);
  assert.deepEqual(next.card.resolves, [need.ref]);
  await w.publish(next.draft, 'New evidence');
  const shown = await w.show(old.ref);
  assert.deepEqual(shown.updates.map(link => link.relation), ['contradicts']);
  assert.deepEqual(shown.relations.map(link => link.current), [true, false]);
  assert.equal(await readFile(join(root, shown.guide), 'utf8'), 'Original text');
  const v2 = await w.create('coverage', { from: old.ref });
  await w.publish(v2.draft, 'Revised');
  assert.equal((await find('acceptance replay', '--auto')).updates, undefined);
  await w.retire(next.draft, 'Withdrawn');
  assert.equal((await w.show(old.ref)).updates, undefined);
});

test('a single slot favors counterevidence and batch exclusions apply to indirect hits too', () => {
  const records = [record('base', { errors: ['Locale mismatch'] }), record('z', { contradicts: ['base@1'] }),
    record('a', { limits: ['base@1'], not_when: ['after-failure'] }), record('b', { on: ['quote'] }), record('c', { on: ['quote'] })];
  const req = new Request(records);
  req.start('quote');
  req.observe(failure);
  const last = req.flush();
  assert.deepEqual(last.hits.map(hit => hit.ref), ['z@1']);
  assert.deepEqual(last.hits[0].via, ['contradicts base@1', 'Locale mismatch']);
  assert.equal(req.state.hinted.length, 3);
  const guarded = new Request(records.filter(r => r.ref !== 'z@1'));
  guarded.observe(failure);
  assert.equal(guarded.flush().hits[0].updates, undefined);
});

test('one-hop views on the board/kiosk cards require an explicit link and respect exclusions', async () => {
  const fixture = async name => JSON.parse(await readFile(join(repo, 'evals/fixtures', name, 'card.json')));
  const [old, correction] = await Promise.all([fixture('board-method'), fixture('kiosk-refinement')]);
  const base = record('coverage', old);
  const records = [base, record('floor', correction)];
  const prompt = 'acceptance replay';
  assert.equal(new Request(records).start(prompt).hits[0].updates, undefined);
  records[1] = record('floor', { ...correction, limits: [base.ref] });
  records.push(record('next', { refines: ['floor@1'] }));
  const req = new Request(records);
  const first = req.start(prompt);
  assert.deepEqual(first.usage.map(event => event.ref), ['coverage@1', 'floor@1']);
  assert.match(first.text, /floor\/1\/files\/README.md/);
  assert.doesNotMatch(first.text, /next@1/);
  assert.equal(req.observe(guide('floor')).afterHint, true);
  const excluded = 'acceptance replay; spec says fault is intermittent';
  assert.equal(new Request(records).start(excluded).hits[0].updates, undefined);
  assert.equal(new Request(records).start('售票机上线验收').text, undefined);
});
