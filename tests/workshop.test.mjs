import { test } from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Workshop } from '../skills/reactrell/lib/workspace.mjs';
import { card, glob, nearbyHint, parseRef, rank } from '../skills/reactrell/lib/match.mjs';
import { bytes, projectPath } from '../skills/reactrell/lib/files.mjs';
import { recordUsageSync, usageSummary } from '../skills/reactrell/lib/usage.mjs';
import { cli, cliInput, exec, project, repo } from './util.mjs';

async function draft(w, name, options, guide = 'A method with an explicit precondition.\n') {
  const d = await w.create(name, options);
  await writeFile(join(w.root, d.path, 'README.md'), guide);
  return d;
}

test('later requests find a saved method; new methods surface old needs and keep exact ancestry', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  assert.deepEqual(await w.catalog(), { records: [], errors: [] });
  const need = await draft(w, 'lost-context', { kind: 'need', summary: 'Need to compare request history', on: ['缓存'] });
  await w.publish(need.draft, 'Current checks reset the context too early.');
  const old = await draft(w, 'history-check', { summary: 'Compare request history', on: ['缓存'], signals: ['cache.set('], paths: ['src/**/quote.js'] });
  const marker = join(root, 'ran');
  await writeFile(join(root, old.path, 'probe.mjs'), `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'ran')`);
  const first = await w.publish(old.draft, 'Checks independent requests in a local fixture.');
  assert.deepEqual(first.related.map(x => x.ref), [need.draft]);
  await assert.rejects(readFile(marker), { code: 'ENOENT' });
  const later = new Workshop(root);
  const { records } = await later.catalog();
  assert.deepEqual(rank(records, { source: 'cache.set(key, result)', automatic: true }).map(x => x.ref), [old.draft]);
  const next = await draft(later, 'history-check', { from: old.draft, uses: [need.draft] }, 'Check two different request histories.');
  await later.publish(next.draft, 'Retained both positive and negative cases.');
  assert.equal((await w.show('history-check')).ref, next.draft);
  assert.deepEqual((await w.show(old.draft)).referencedBy, [next.draft]);
  await later.retire(next.draft, 'These requests can now share state.');
  assert.equal((await later.catalog()).records.some(r => r.ref.startsWith('history-check@')), false);
  assert.equal((await later.show('history-check')).active, false);
  assert.equal((await later.show(old.draft)).active, true);
  await assert.rejects(later.exportMethod(old.draft), /retired/);
  assert.equal((await later.create('history-check', { from: old.draft })).draft, 'history-check@4');
});

test('retirement uses a pinned original, reads old full snapshots, and can be used as a draft source', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  const first = await draft(w, 'example', { summary: 'Attached method' });
  await writeFile(join(root, first.path, 'sample.bin'), Buffer.alloc(2 * 1024 * 1024, 0x55));
  const published = await w.publish(first.draft, 'Original files.');
  const retired = await w.retire(first.draft, 'Not currently used.');
  assert.equal(retired.path, published.path);
  assert.equal(retired.snapshotOf, first.draft);
  assert.deepEqual(await readdir(join(root, '.actrell/history/example/2')), ['record.json']);
  const saved = await w.show(retired.ref);
  assert.equal(saved.snapshotOf, first.draft);
  assert.equal(saved.active, false);
  const restored = await w.create('example', { from: retired.ref });
  assert.equal(restored.card.from, retired.ref);
  assert.equal((await readFile(join(root, restored.path, 'sample.bin'))).length, 2 * 1024 * 1024);
  await w.publish(restored.draft, 'Restored from retirement.');
  const retiredAgain = await w.retire(restored.draft, 'No longer needed.');
  const legacyDir = join(root, '.actrell/history/example/4');
  const legacy = JSON.parse(await readFile(join(legacyDir, 'record.json')));
  delete legacy.snapshotOf;
  await writeFile(join(legacyDir, 'record.json'), JSON.stringify(legacy));
  const { cp } = await import('node:fs/promises');
  await cp(join(root, retiredAgain.path), join(legacyDir, 'files'), { recursive: true });
  assert.equal((await w.show(retiredAgain.ref)).active, false);
  const pointer = join(root, '.actrell/history/example/2/record.json');
  const record = JSON.parse(await readFile(pointer));
  await writeFile(pointer, JSON.stringify({ ...record, snapshotOf: 'other@1' }));
  await assert.rejects(w.show(retired.ref), /Invalid retirement snapshot pointer/);
  await writeFile(pointer, JSON.stringify(record));
  await writeFile(join(root, published.path, 'sample.bin'), 'changed');
  await assert.rejects(w.show(retired.ref), /Snapshot changed/);
});

test('draft creation can clear each inherited list without changing source history', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  const need = await draft(w, 'need', { kind: 'need', summary: 'A referenced need' });
  await w.publish(need.draft, 'Observed.');
  const first = await draft(w, 'base', { summary: 'Original method', on: ['prompt'], paths: ['src/**'],
    signals: ['marker'], uses: [need.draft], nearby: true });
  await w.publish(first.draft, 'Original.');
  const run = join(repo, 'skills/reactrell/run.mjs');
  await assert.rejects(cli(root, run, 'new', 'fork', '--from', first.draft, '--clear', 'on', '--on', 'other'), /Cannot clear and supply on/);
  await assert.rejects(cli(root, run, 'new', 'fork', '--from', first.draft, '--clear', 'path'), /--clear expects/);
  const next = await cli(root, run, 'new', 'fork', '--from', first.draft, '--clear', 'on', '--clear', 'paths',
    '--clear', 'signals', '--clear', 'uses', '--no-nearby');
  for (const key of ['on', 'paths', 'signals', 'uses']) assert.deepEqual(next.card[key], []);
  assert.equal(next.card.nearby, undefined);
  assert.equal(next.card.from, first.draft);
  assert.equal((await w.show(first.draft)).card.nearby, true);
  const partial = await w.create('partial', { from: first.draft, on: [] });
  assert.deepEqual(partial.card.on, []);
  assert.deepEqual(partial.card.paths, ['src/**']);
});

test('show keeps the current revision of the same name out of related results', async t => {
  const w = new Workshop(await project(t));
  const original = await draft(w, 'shared', { kind: 'need', summary: 'Cache entry missing', paths: ['src/**'] });
  await w.publish(original.draft, 'A recorded observation.');
  const revised = await draft(w, 'shared', { from: original.draft, kind: 'method' });
  await w.publish(revised.draft, 'A proposed method.');
  const other = await draft(w, 'other', { summary: 'Cache entry check', paths: ['src/**'] });
  await w.publish(other.draft, 'A separate method.');
  const shown = await w.show(original.draft);
  assert.deepEqual(shown.revisions, [revised.draft, original.draft]);
  assert.deepEqual(shown.related.map(r => r.ref), [other.draft]);
  assert.deepEqual(shown.referencedBy, [revised.draft]);
});

test('one publication wins, copies are independent, damaged versions are not executed or silently replaced', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  const a = await draft(w, 'choose', { summary: 'Independent reference check', on: ['check'] });
  const outcomes = await Promise.allSettled([w.publish(a.draft, 'First.'), new Workshop(root).publish(a.draft, 'Second.')]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  await assert.rejects(w.publish(a.draft, 'Repeated.'), /Stale/);
  const portable = await w.exportMethod(a.draft);
  const normal = await w.exportMethod(a.draft, 'tests/reference');
  assert.match(await readFile(join(root, portable.skill, 'SKILL.md'), 'utf8'), /name: ra-choose-v1/);
  assert.equal((await w.exportMethod(a.draft)).unchanged, true);
  await writeFile(join(root, portable.skill, 'SKILL.md'), 'Changed export');
  await assert.rejects(w.exportMethod(a.draft), /A different export already exists/);
  assert.equal(await readFile(join(root, portable.skill, 'SKILL.md'), 'utf8'), 'Changed export');
  assert.equal(normal.folder, 'tests/reference');
  await assert.rejects(w.exportMethod(a.draft, 'tests/reference'), /Already exists/);
  await assert.rejects(w.exportMethod(a.draft, '../elsewhere'), /project-relative/);
  await writeFile(join(root, a.path, 'README.md'), 'Changed draft');
  const saved = await w.show(a.draft);
  assert.notEqual(await readFile(join(root, saved.guide), 'utf8'), 'Changed draft');
  await writeFile(join(root, saved.guide), 'Changed snapshot');
  await assert.rejects(w.show(a.draft), /Snapshot changed/);
  assert.match(await readFile(join(root, normal.folder, 'README.md'), 'utf8'), /explicit precondition/);
});

test('reject missing dependencies and linked material; error in one record does not hide others', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  const dependent = await draft(w, 'dependent', { summary: 'Needs other version', uses: ['missing@2'] });
  await assert.rejects(w.publish(dependent.draft, 'Not complete'), /No such revision/);
  const draftPath = join(root, dependent.path);
  await symlink(join(draftPath, 'README.md'), join(draftPath, 'link.md'));
  await assert.rejects(w.draft(dependent.draft), /regular file/);
  const good = await draft(w, 'good', { summary: 'Valid method' });
  await w.publish(good.draft, 'Checked.');
  await mkdir(join(root, '.actrell/history/broken/1'), { recursive: true });
  await writeFile(join(root, '.actrell/history/broken/1/record.json'), 'broken json');
  const result = await w.catalog();
  assert.deepEqual(result.records.map(x => x.ref), [good.draft]);
  assert.match(result.errors[0], /^broken:/);
});

test('method and need with overlapping path patterns find each other despite unrelated wording', async t => {
  const w = new Workshop(await project(t));
  const need = await draft(w, 'blocker', { kind: 'need', summary: '未决', paths: ['src/**/cache*.js'] });
  await w.publish(need.draft, 'Relevant to cache modules.');
  const other = await draft(w, 'elsewhere', { kind: 'need', summary: '未决', paths: ['src/**/cache*.ts'] });
  await w.publish(other.draft, 'Not the same file type.');
  const method = await draft(w, 'observer', { summary: 'Calibrate', paths: ['src/**/cache*.js'] });
  assert.deepEqual((await w.publish(method.draft, 'Method scope recorded.')).related.map(x => x.ref), [need.draft]);
  assert.deepEqual((await w.show(need.draft)).related.map(x => x.ref), [method.draft]);
  const narrower = await draft(w, 'detector', { summary: 'Calibration', paths: ['src/quotes/cache-v1.*'] });
  assert.deepEqual((await w.publish(narrower.draft, 'Versioned check.')).related.map(x => x.ref).sort(), [need.draft, other.draft]);
});

test('publishing and showing method/need records link shared error signatures even if nothing else matches', async t => {
  const w = new Workshop(await project(t));
  const need = await draft(w, 'waiting', { kind: 'need', summary: 'Blocked', errors: ['ECONNRESET'] });
  await w.publish(need.draft, 'Observed in a failed command.');
  const other = await draft(w, 'uncertain', { kind: 'need', summary: 'Unresolved', errors: ['econnreset'] });
  await w.publish(other.draft, 'A different literal signature.');
  const method = await draft(w, 'transport', { summary: 'Investigate interruption', errors: ['ECONNRESET'] });
  assert.deepEqual((await w.publish(method.draft, 'Shares the diagnostic signature.')).related.map(x => x.ref), [need.draft]);
  assert.deepEqual((await w.show(method.draft)).related.map(x => x.ref), [need.draft]);
  assert.deepEqual((await w.show(need.draft)).related.map(x => x.ref), [method.draft]);
  const later = await draft(w, 'recheck', { kind: 'need', summary: 'Pending', errors: ['ECONNRESET'] });
  assert.deepEqual((await w.publish(later.draft, 'Another occurrence.')).related.map(x => x.ref), [method.draft]);
});

test('discard previews an exact stale draft and never removes its matching history or other drafts', async t => {
  const root = await project(t);
  const w = new Workshop(root);
  const initial = await draft(w, 'example', { summary: 'A retained method' });
  await w.publish(initial.draft, 'Original.');
  const stale = await draft(w, 'example', { from: initial.draft }, 'Unpublished work.');
  await w.retire(initial.draft, 'No longer active.');
  const next = await draft(w, 'example', { from: initial.draft });
  await assert.rejects(w.publish(stale.draft, 'Should fail.'), /Stale/);
  const run = join(repo, 'skills/reactrell/run.mjs');
  assert.equal((await cli(root, run, 'discard', stale.draft)).discarded, false);
  assert.equal(await readFile(join(root, stale.path, 'README.md'), 'utf8'), 'Unpublished work.');
  await assert.rejects(cli(root, run, 'discard', 'example', '--yes'), /exact revision: discard example@N/);
  assert.equal((await cli(root, run, 'discard', stale.draft, '--yes')).discarded, true);
  await assert.rejects(readFile(join(root, stale.path, 'README.md')), { code: 'ENOENT' });
  assert.equal((await w.show(stale.draft)).active, false);
  assert.equal((await w.draft(next.draft)).path, next.path);
  assert.equal((await w.show(initial.draft)).active, true);
  const outside = await project(t);
  await writeFile(join(outside, 'keep.txt'), 'Outside the project.');
  await symlink(outside, join(root, next.path, 'external'), 'dir');
  await symlink(outside, join(root, '.actrell/drafts/example/99'), 'dir');
  await assert.rejects(cli(root, run, 'discard', 'example@99', '--yes'), /not a link/);
  await cli(root, run, 'discard', next.draft, '--yes');
  assert.equal(await readFile(join(outside, 'keep.txt'), 'utf8'), 'Outside the project.');
});

test('bundle read errors distinguish hard links, non-regular files, and size limits', async t => {
  const root = await project(t);
  const path = join(root, 'file');
  await writeFile(path, '123');
  await assert.rejects(bytes(root, 100), /regular file/i);
  await assert.rejects(bytes(path, 2), /byte limit/i);
  const alt = join(root, 'hard-link');
  await link(path, alt);
  await assert.rejects(bytes(alt, 100), /hard link/i);
});

test('signals use code identifier boundaries; short manual terms stay searchable', () => {
  const r = [{ ref: 'write@1', card: card({ summary: 'DB IO 缓存', signals: ['set', 'cache_set', '$write'] }) }];
  assert.deepEqual(rank(r, { source: 'my_cache_setter my$write other_set cache$set CACHE_SET 变量set', automatic: true }), []);
  assert.deepEqual(rank(r, { source: 'cache_set(key); $write(data); set(key)', automatic: true })[0].via, ['set', 'cache_set', '$write']);
  for (const text of ['db', 'IO', '存']) {
    assert.equal(rank(r, { text }).length, 1);
    assert.deepEqual(rank(r, { text, automatic: true }), []);
  }
});

test('English phrase endpoints have boundaries, while Han phrases can appear inside a sentence', () => {
  const options = { automatic: true };
  const r = [{ ref: 'notes@1', card: card({ summary: 'Incident notes', on: ['rate limit', 'on-call', '缓存串值'] }) }];
  assert.deepEqual(rank(r, { ...options, text: 'An accurate limitation for a non-callable object' }), []);
  assert.equal(rank(r, { ...options, text: 'Accurate limitation; can we adjust the rate limit?' }).length, 1);
  assert.equal(rank(r, { ...options, text: 'Ask on-call. 排查缓存串值问题。' })[0].via.length, 2);
});

test('weak hints are opt-in, require separate lexical clues, and abstain on ties', () => {
  const c = card({ summary: '并发请求 错读旧数据', on: ['缓存串值'], nearby: true });
  const a = { ref: 'check@1', card: c };
  assert.equal(nearbyHint([a], '并发请'), undefined);
  assert.equal(nearbyHint([a], '并发请求'), undefined);
  for (const generic of ['接口文档', '性能优化']) {
    for (const summary of [`${generic} 缓存错读`, `${generic.slice(0, 2)} ${generic.slice(2)}`]) {
      const c = card({ summary, nearby: true });
      assert.equal(nearbyHint([{ ref: 'generic@1', card: c }], `请做${generic}`), undefined);
    }
  }
  assert.equal(nearbyHint([a], '并发请求会读到别人的旧数据').ref, a.ref);
  assert.equal(nearbyHint([{ ...a, card: { ...c, nearby: false } }], '并发请求会读到别人的旧数据'), undefined);
  assert.equal(nearbyHint([a, { ...a, ref: 'other@1' }], '并发请求会读到别人的旧数据'), undefined);
});

test('matching and references are local and distinguish explicit hints from broad search', () => {
  assert.equal(glob('src/**/cache*.js', 'src/cache.js'), true);
  assert.equal(glob('src/**/cache*.js', 'src/quote/us/cache-v2.js'), true);
  assert.equal(glob('src/*/cache.js', 'src/quote/us/cache.js'), false);
  assert.equal(glob('src/**/cache*.js', 'tests/cache.js'), false);
  assert.throws(() => card({ summary: 'x', paths: ['../*'] }), /project-relative/);
  assert.throws(() => parseRef('method@1\n'), /Expected/);
  assert.throws(() => parseRef('method@01'), /Expected/);
  assert.equal(projectPath('/project', '../outside'), undefined);
  const r = [{ ref: 'check@1', card: card({ summary: '检查缓存是否影响币种', on: ['cache'] }) }];
  assert.deepEqual(rank(r, { text: 'my cacheable field', automatic: true }), []);
  assert.equal(rank(r, { text: '换币种' }).length, 1);
  assert.deepEqual(rank(r, { text: '换币种', automatic: true }), []);
});

test('situation triggers hint only in the named situation; negative triggers suppress automatic hints but stay visible to manual lookup', () => {
  const guarded = card({ summary: 'Check whether acceptance misses a class of solutions',
    when: ['edited-cleanly'], not_on: ['累计器'], not_when: ['revisit-file'] });
  const r = [{ ref: 'coverage@1', card: guarded }];
  assert.deepEqual(rank(r, { automatic: true }), []);
  assert.deepEqual(rank(r, { automatic: true, situations: ['after-failure'] }), []);
  for (const name of ['after-failure', 'repeated-failure', 'edited-cleanly']) {
    const broad = [{ ref: 'broad@1', card: card({ summary: 'Broad', when: [name] }) }];
    assert.deepEqual(rank(broad, { automatic: true, situations: [name] }), []);
    assert.deepEqual(rank(broad, { situations: [name] })[0].when, [name]);
  }
  assert.deepEqual(rank(r, { automatic: true, situations: ['edited-cleanly', 'revisit-file'] }), []);
  assert.deepEqual(rank(r, { automatic: true, text: 'the accumulator 累计器', situations: ['edited-cleanly'] }), []);
  const manual = rank(r, { text: '累计器', situations: ['edited-cleanly'] })[0];
  assert.deepEqual(manual.suppressedBy, ['累计器']);
  assert.deepEqual(manual.when, ['edited-cleanly']);
  assert.throws(() => card({ summary: 'x', when: ['wrapping-up'] }), /when: use/);
  assert.throws(() => card({ summary: 'x', not_when: ['wrapping-up'] }), /not_when: use/);
  const loose = card({ summary: '并发请求 错读旧数据', nearby: true, not_when: ['after-failure'] });
  assert.equal(nearbyHint([{ ref: 'loose@1', card: loose }], '并发请求读到旧数据').ref, 'loose@1');
  assert.equal(nearbyHint([{ ref: 'loose@1', card: loose }], '并发请求读到旧数据', { situations: ['after-failure'] }), undefined);
  assert.throws(() => card({ summary: 'x', when: ['bored'] }), /when: use/);
  assert.throws(() => card({ summary: 'x', not_when: ['bored'] }), /not_when: use/);
});

test('situations and negative triggers round-trip through the CLI and can be cleared on a new draft', async t => {
  const root = await project(t);
  const run = join(repo, 'skills/reactrell/run.mjs');
  await assert.rejects(cliInput(root, run, 'Note.', 'keep', 'bad', '--summary', 'x', '--when', 'bored'), /--when expects/);
  await cliInput(root, run, '解释全部样本不等于穷尽全部解。', 'keep', 'coverage-need', '--need',
    '--summary', '验收检查是否漏掉某类解', '--when', 'edited-cleanly', '--not-on', '演示', '--not-when', 'revisit-file');
  const shown = await cli(root, run, 'show', 'coverage-need@1');
  assert.deepEqual(shown.card.when, ['edited-cleanly']);
  assert.deepEqual(shown.card.not_on, ['演示']);
  assert.deepEqual(shown.card.not_when, ['revisit-file']);
  const find = async (...args) => (await cli(root, run, 'find', ...args)).matches;
  assert.deepEqual(await find('看看这次改动', '--auto'), []);
  await assert.rejects(find('--auto', '--when', 'wrapping-up'), /--when expects/);
  assert.deepEqual(await find('--auto', '--when', 'edited-cleanly'), []);
  assert.equal((await find('看看这次改动', '--when', 'edited-cleanly'))[0].ref, 'coverage-need@1');
  assert.deepEqual(await find('请演示怎么用', '--auto', '--when', 'edited-cleanly'), []);
  assert.deepEqual((await find('请演示怎么用', '--when', 'edited-cleanly'))[0].suppressedBy, ['演示']);
  await assert.rejects(cli(root, run, 'find', 'x', '--when', 'bored'), /--when expects/);
  const next = await cli(root, run, 'new', 'coverage-need', '--from', 'coverage-need@1', '--clear', 'when', '--clear', 'not_on');
  assert.deepEqual(next.card.when, []);
  assert.deepEqual(next.card.not_on, []);
  assert.deepEqual(next.card.not_when, ['revisit-file']);
});

test('usage metadata records only hint and read events and refuses linked logs', async t => {
  const root = await project(t);
  const run = join(repo, 'skills/reactrell/run.mjs');
  const summary = async value => JSON.parse((await exec(process.execPath, [run, 'usage'], {
    cwd: root, env: { ...process.env, REACTRELL_USAGE: value },
  })).stdout);
  const previous = process.env.REACTRELL_USAGE;
  t.after(() => { if (previous === undefined) delete process.env.REACTRELL_USAGE; else process.env.REACTRELL_USAGE = previous; });
  delete process.env.REACTRELL_USAGE;
  const logPath = join(root, '.actrell/usage.jsonl');
  assert.equal(recordUsageSync(root, { event: 'hint', ref: 'a@1' }).recorded, false);
  await assert.rejects(readFile(logPath), { code: 'ENOENT' });
  const off = await summary('');
  assert.equal(off.events, 0);
  assert.match(off.notice, /off by default.*REACTRELL_USAGE=1/);
  process.env.REACTRELL_USAGE = '1';
  recordUsageSync(root, { event: 'hint', ref: 'a@1', nearby: true, secret: 'never stored' });
  recordUsageSync(root, { event: 'read', ref: 'a@1', text: 'never stored either' });
  recordUsageSync(root, { event: 'hint', ref: 'a@1' });
  const log = await readFile(join(root, '.actrell/usage.jsonl'), 'utf8');
  assert.doesNotMatch(log, /never stored|secret/);
  const enabled = await summary('1');
  assert.deepEqual(enabled, { events: 3, unreadable: 0, refs: [{ ref: 'a@1', hints: 2, nearby: 1, reads: 1 }] });
  assert.deepEqual(await summary(''), { ...enabled, notice: off.notice });
  assert.throws(() => recordUsageSync(root, { event: 'save', ref: 'a@1' }), /hint or read/);
  assert.throws(() => recordUsageSync(root, { event: 'hint', ref: 'A@1' }), /Expected/);
  assert.equal((await usageSummary(root)).refs.length, 1);
  const alternate = await project(t);
  await mkdir(join(alternate, 'real'));
  await symlink(join(alternate, 'real'), join(alternate, '.actrell'), 'dir');
  assert.throws(() => recordUsageSync(alternate, { event: 'hint', ref: 'a@1' }), /not a link/);
  await link(join(root, '.actrell/usage.jsonl'), join(root, 'linked-log'));
  assert.throws(() => recordUsageSync(root, { event: 'hint', ref: 'a@1' }), /linked or non-regular/);
});

test('drafts link to related drafts on create and publish but never enter automatic recall', async t => {
  const w = new Workshop(await project(t));
  const pending = await draft(w, 'cache-miss', { kind: 'need', summary: 'Cache entry missing on retry', paths: ['src/**/cache*.js'] });
  const result = await draft(w, 'retry-backoff', { kind: 'method', summary: 'Retry with backoff for cache misses', paths: ['src/**/cache*.js'] });
  assert.deepEqual(result.relatedDrafts.map(x => x.ref), [pending.draft]);
  // Same-kind drafts still surface: a new method should find an existing method draft.
  const sibling = await draft(w, 'retry-jitter', { kind: 'method', summary: 'Retry with jitter for cache misses', paths: ['src/**/cache*.js'] });
  assert.ok(sibling.relatedDrafts.some(x => x.ref === result.draft));
  // Same-name drafts and unrelated drafts do not leak into the suggestions.
  const unrelated = await draft(w, 'unrelated', { kind: 'need', summary: 'Database migration ordering', paths: ['db/**'] });
  await writeFile(join(w.root, result.path, 'README.md'), 'Retry guidance text.');
  await w.publish(pending.draft, 'Pending draft verified.');
  const same = await draft(w, 'cache-miss', { from: pending.draft, kind: 'method', summary: 'Cache entry missing on retry, revised' });
  // Same-name drafts are excluded; other topical drafts may still link.
  assert.ok(!same.relatedDrafts?.some(x => x.ref.startsWith('cache-miss@')));
  // Publishing also links topical same-kind drafts, without linking itself.
  const published = await w.publish(result.draft, 'Checked against a local fixture.');
  assert.ok(published.relatedDrafts.some(x => x.ref === sibling.draft));
  assert.ok(!published.relatedDrafts.some(x => x.ref === result.draft || x.ref === pending.draft));
  assert.deepEqual((await w.catalog()).records.map(r => r.ref).sort(), ['cache-miss@1', 'retry-backoff@1']);
  assert.equal(unrelated.draft.startsWith('unrelated@'), true);
  const { drafts } = await w.draftCatalog();
  assert.deepEqual(drafts.map(d => d.ref).sort(), [same.draft, sibling.draft, unrelated.draft].sort());
});
