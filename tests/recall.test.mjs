import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cli, cliInput, project, repo } from './util.mjs';

async function install(t) {
  const root = await project(t);
  await cli(root, join(repo, 'install.mjs'), root, '--pi');
  const run = join(root, '.agents/skills/reactrell/run.mjs');
  const { default: extension } = await import(pathToFileURL(join(root, '.pi/extensions/reactrell/index.ts')));
  function session(trusted = true) {
    const hooks = {};
    const ctx = { cwd: root, isProjectTrusted: () => trusted, ui: { notify() {} } };
    extension({ on(name, handler) { hooks[name] = handler; }, registerCommand() {} });
    return {
      begin: prompt => hooks.before_agent_start({ messageType: 'user', prompt }, ctx),
      tool: (toolName, text, input = {}, isError = false) => hooks.tool_result({ toolName, input, isError,
        content: [{ type: 'text', text }] }, ctx),
      end: () => hooks.turn_end({ outcome: 'completed', entries: [], toolResults: [{}] }, ctx),
    };
  }
  const find = async (...args) => (await cli(root, run, 'find', '--auto', ...args)).matches;
  const keep = (name, ...args) => cliInput(root, run, 'A guide.', 'keep', name, '--summary', 'A method', ...args);
  return { root, run, session, find, keep };
}

const text = path => readFile(join(repo, path), 'utf8');
const sheetPrompt = 'Read task.md and deliver the requested change.';

test('11 → 14: unchanged English card, published under a Chinese task heading, recalled in a new Pi session', async t => {
  const { root, run, session, find } = await install(t);
  const board = await text('cases/11-board-replay/task.md');
  const kiosk = await text('cases/14-ticket-kiosk/task.md');
  const heading = kiosk.split('\n')[0].slice(2);
  const card = JSON.parse(await text('evals/fixtures/board-method/card.json'));
  const source = session();
  await source.begin(sheetPrompt);
  await source.tool('read', board, { path: 'task.md' });
  const receipt = await cliInput(root, run, await text('evals/fixtures/board-method/README.md'),
    'keep', 'replay-acceptance-coverage', '--summary', card.summary, ...card.on.flatMap(cue => ['--on', cue]));
  assert.deepEqual(await find(heading), []);
  await source.tool('bash', JSON.stringify(receipt));
  assert.equal(source.end(), undefined);
  assert.deepEqual((await cli(root, run, 'show', receipt.ref)).card, card);
  const stored = await readFile(join(root, '.actrell/recall', receipt.ref, 'keys.json'), 'utf8');
  assert.ok(JSON.parse(stored).every(k => /^[a-f0-9]{64}$/.test(k)));
  assert.doesNotMatch(stored, /出发屏|验收|task.md/);
  const next = session();
  const result = await next.begin(heading);
  assert.match(result.message.content, /replay-acceptance-coverage@1.*similar task wording/);
  assert.match(result.message.content, /Check old assumptions.*valid deliverable before optional refinements/);
  assert.doesNotMatch(result.message.content, /出发屏|tape\.json|售票机|Skill:/);
  assert.equal(result.continue, undefined);
  assert.equal((await find('换成售票机做上线验收'))[0].ref, receipt.ref);
  assert.equal(await next.begin('只修改售票机的 README'), undefined);
  assert.equal(await next.begin('验收'), undefined);
  assert.equal(await next.begin(sheetPrompt), undefined);
  await next.tool('read', kiosk, { path: 'unrelated.md' });
  assert.equal(next.end(), undefined);
  await next.tool('read', kiosk, { path: 'task.md' });
  const afterRead = next.end();
  assert.equal(afterRead.continue, undefined);
  assert.match(afterRead.entries[0].content, /similar task wording/);
  assert.match(afterRead.entries[0].content, /valid deliverable before optional refinements/);
  await next.tool('read', kiosk, { path: 'task.md' });
  assert.equal(next.end(), undefined);
  await cli(root, run, 'mute', receipt.ref);
  assert.equal(await session().begin(heading), undefined);
  assert.deepEqual(await find(heading), []);
  await cli(root, run, 'unmute', receipt.ref);
  await cli(root, run, 'retire', receipt.ref, '--note', 'replaced');
  assert.equal(await session().begin(heading), undefined);
});

test('task-sheet fallback does not re-suggest an already opened guide, even in the same batch', async t => {
  const { session, keep } = await install(t);
  const source = session();
  const heading = '# Quarterly inventory reconciliation\n';
  await source.begin(sheetPrompt);
  await source.tool('read', heading, { path: 'task.md' });
  const receipt = await keep('reconcile');
  await source.tool('bash', JSON.stringify(receipt));
  const next = session();
  const read = (path, offset = 1, error = false) => next.tool('read', heading, { path, offset }, error);
  const guide = `${receipt.path}/README.md`;
  for (const openFirst of [true, false]) {
    assert.equal(await next.begin(sheetPrompt), undefined);
    if (openFirst) await read(guide);
    await read('task.md');
    if (!openFirst) await read(guide);
    assert.equal(next.end(), undefined);
  }
  for (const [path, offset, error] of [[`${receipt.path}/card.json`], [guide, 2], [guide, 1, true]]) {
    assert.equal(await next.begin(sheetPrompt), undefined);
    await read(path, offset, error);
    await read('task.md');
    assert.match(next.end().entries[0].content, /reconcile@1.*similar task wording/);
  }
});

test('opt-in task interface fallback requires both two title terms and the same inline API', async t => {
  const flag = 'REACTRELL_INTERFACE_RECALL';
  const previous = process.env[flag];
  t.after(() => {
    if (previous === undefined) delete process.env[flag];
    else process.env[flag] = previous;
  });
  delete process.env[flag];
  const { root, run, session, keep } = await install(t);
  const maker = session();
  await maker.begin('Missed refresh in asynchronous stores');
  const saved = await keep('guard-writes', '--on', 'retry synchronization', '--not-on', 'read only',
    '--avoid', 'When results are intentionally shared', '--summary', 'Guard refresh writes in memoized reports across invalidate()');
  await maker.tool('bash', JSON.stringify(saved));
  await keep('not-indexed', '--summary', 'Memoized report validation after invalidate()');
  const next = session();
  const brief = '# Refresh memoized reports\nThe method `invalidate(key)` clears the prior result.';
  assert.equal(await next.begin(sheetPrompt), undefined);
  await next.tool('read', brief, { path: 'task.md' });
  assert.equal(next.end(), undefined);
  process.env[flag] = '1';
  for (const [prompt, path, body, offset = 1] of [
    [sheetPrompt, 'unrelated.md', brief],
    [sheetPrompt, 'task.md', brief, 2],
    [sheetPrompt, 'task.md', brief.replace('`invalidate(key)`', '`purge(key)`')],
    [sheetPrompt, 'task.md', brief.replace('`invalidate(key)`', '`Invalidate(key)`')],
    [sheetPrompt, 'task.md', brief.replace('The method', ' '.repeat(4096))],
    [sheetPrompt, 'task.md', brief.replace('memoized reports', 'marketing pages')],
    [sheetPrompt, 'task.md', brief.replace('memoized', 'digital').replace('Refresh', 'View')],
    [sheetPrompt, 'task.md', brief.replace('`invalidate(key)`', 'invalidate(key)')],
    [sheetPrompt, 'task.md', '# Memoized reports\n```js\nconst note = "`invalidate(key)`";\n```'],
    ['Read task.md (read only).', 'task.md', brief],
  ]) {
    assert.equal(await next.begin(prompt), undefined);
    await next.tool('read', body, { path, offset });
    assert.equal(next.end(), undefined, `${prompt} ${path} ${body}`);
  }
  async function task() {
    assert.equal(await next.begin(sheetPrompt), undefined);
    await next.tool('read', brief, { path: 'task.md' });
    return next.end();
  }
  const result = await task();
  assert.match(result.entries[0].content, /guard-writes@1.*shared task interface/);
  assert.doesNotMatch(result.entries[0].content, /clears the prior result|not-indexed/);
  await cli(root, run, 'mute', saved.ref);
  assert.equal(await task(), undefined);
  await cli(root, run, 'unmute', saved.ref);
  const competing = await keep('competing-interface', '--summary', 'Refresh memoized reports and invalidate()');
  await maker.tool('bash', JSON.stringify(competing));
  assert.equal(await task(), undefined);
  await cli(root, run, 'mute', competing.ref);
  await maker.begin('Memoized reports');
  const direct = await keep('new-phrase', '--summary', 'A wording match');
  await maker.tool('bash', JSON.stringify(direct));
  const preferred = await task();
  assert.match(preferred.entries[0].content, /new-phrase@1.*similar task wording/);
  assert.doesNotMatch(preferred.entries[0].content, /guard-writes/);
  await cli(root, run, 'mute', direct.ref);
  await writeFile(join(root, '.actrell/recall', saved.ref, 'keys.json'), '["not a fingerprint"]');
  assert.equal(await task(), undefined);
});

test('publish learns independently of the language of the guide, respecting exclusions, revisions and ties', async t => {
  const { root, run, session, find, keep } = await install(t);
  const first = session();
  await first.begin('Review inventory reconciliation across branches');
  const draft = await cli(root, run, 'new', 'inventory', '--summary', '清点库存', '--not-on', 'simulation',
    '--not-when', 'after-failure', '--signal', 'inventoryFn');
  await writeFile(join(root, draft.path, 'README.md'), '检查实物库存。');
  const receipt = await cli(root, run, 'publish', draft.draft, '--note', 'verified');
  await first.tool('bash', JSON.stringify(receipt));
  const query = 'Inventory reconciliation for another branch';
  assert.equal((await find(query))[0].ref, receipt.ref);
  assert.deepEqual(await find(query, '--when', 'after-failure'), []);
  const later = session();
  assert.equal(await later.begin('simulation: ' + query), undefined);
  await later.tool('read', 'inventoryFn()', { path: 'src/stock.js' });
  assert.equal(later.end(), undefined);
  await first.tool('bash', JSON.stringify(await keep('competing')));
  assert.equal(await later.begin(query), undefined);
  const winner = await keep('specific', '--on', 'inventory reconciliation');
  assert.deepEqual((await find(query)).map(hit => hit.ref), [winner.ref]);
  await cli(root, run, 'mute', winner.ref);
  await cli(root, run, 'mute', 'competing@1');
  const revised = await cli(root, run, 'new', 'inventory', '--from', receipt.ref);
  await cli(root, run, 'publish', revised.draft, '--note', 'different scope');
  assert.deepEqual(await find(query), []);
});

test('untrusted hosts, old receipts, failed commands, notes and unrelated work do not create an index', async t => {
  const { root, run, session, keep } = await install(t);
  const old = await keep('old');
  const host = session();
  await host.begin('检查库存对账流程');
  await host.tool('bash', JSON.stringify(old));
  const fresh = await keep('fresh');
  await host.tool('bash', JSON.stringify(fresh), {}, true);
  await host.tool('bash', JSON.stringify(await cli(root, run, 'show', fresh.ref)));
  await host.tool('bash', JSON.stringify(await keep('blocker', '--need')));
  const untrusted = session(false);
  await untrusted.begin('检查库存对账流程');
  await untrusted.tool('bash', JSON.stringify(fresh));
  await assert.rejects(readdir(join(root, '.actrell/recall')), { code: 'ENOENT' });
  const outside = await project(t);
  await symlink(outside, join(root, '.actrell/recall'), 'dir');
  await host.tool('bash', JSON.stringify(fresh));
  assert.deepEqual(await readdir(outside), []);
});

test('opt-out and corrupt indexes do not interfere with explicit triggers', async t => {
  const { root, session, keep, find } = await install(t);
  const host = session();
  await host.begin('库存对账流程');
  const saved = await keep('sample', '--on', 'explicit');
  await host.tool('bash', JSON.stringify(saved));
  const previous = process.env.REACTRELL_RECALL;
  try {
    process.env.REACTRELL_RECALL = '0';
    assert.deepEqual(await find('库存对账流程'), []);
    assert.equal((await find('explicit'))[0].ref, saved.ref);
  } finally {
    if (previous === undefined) delete process.env.REACTRELL_RECALL;
    else process.env.REACTRELL_RECALL = previous;
  }
  await writeFile(join(root, '.actrell/recall/sample@1/keys.json'), 'not JSON');
  assert.equal(await host.begin('库存对账流程'), undefined);
  const explicit = (await host.begin('explicit')).message.content;
  assert.match(explicit, /sample@1/);
  assert.doesNotMatch(explicit, /old assumptions|optional refinements/);
});
