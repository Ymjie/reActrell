import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cli, cliInput, exec, project, repo } from './util.mjs';

const installer = join(repo, 'install.mjs');

async function install(t, ...flags) {
  const root = await project(t);
  await cli(root, installer, root, ...flags);
  return { root, run: join(root, '.agents/skills/reactrell/run.mjs') };
}

test('copy-only installation works from a different cwd and refuses to overwrite local changes', async t => {
  const { root, run } = await install(t);
  await assert.rejects(readFile(join(root, '.pi/extensions/reactrell/index.ts')), { code: 'ENOENT' });
  const installPi = await cli(repo, installer, root, '--pi');
  assert.deepEqual(installPi.installed, ['.pi/extensions/reactrell']);
  assert.deepEqual((await cli(repo, installer, root, '--pi')).installed, []);
  assert.deepEqual(await cli(repo, run, 'list', '--project', root), { records: [], errors: [] });
  const skill = join(root, '.agents/skills/reactrell/SKILL.md');
  await writeFile(skill, 'Local change');
  await assert.rejects(cli(repo, installer, root, '--pi'), /Won't overwrite/);
  assert.equal(await readFile(skill, 'utf8'), 'Local change');
});

test('installed keep publishes new text in one call, respects the input limit, and does not overwrite a draft or history', async t => {
  const { root, run } = await install(t);
  const keep = (text, name, ...flags) => cliInput(root, run, text, 'keep', name, '--summary', '比较交接记录', '--on', '交接', ...flags);
  await assert.rejects(keep('  ', 'empty'), /nonempty Markdown/);
  await assert.rejects(keep('汉'.repeat(5462), 'large'), /16384 bytes/);
  await assert.rejects(keep(Buffer.from([0xff]), 'invalid'), /UTF-8/);
  assert.deepEqual((await cli(root, run, 'list')).records, []);
  const need = await keep('缺少可核对的记录。', 'missing-data', '--need');
  assert.equal(need.ref, 'missing-data@1');
  const guide = '# 复查交接\n对照接班方收到的材料，不能只数发送次数。';
  const method = await keep(guide, 'handoff', '--uses', need.ref);
  assert.equal(method.ref, 'handoff@1');
  assert.deepEqual(method.related.map(hit => hit.ref), [need.ref]);
  assert.match(method.note, /did not verify/);
  assert.equal(await readFile(join(root, method.path, 'README.md'), 'utf8'), guide);
  await assert.rejects(readFile(join(root, '.actrell/drafts/handoff/1/README.md')), { code: 'ENOENT' });
  await assert.rejects(keep('Will not replace the method.', 'handoff'), /new handoff --from handoff/);
  await cli(root, run, 'new', 'unfinished', '--summary', 'Already editing');
  await assert.rejects(keep('Will not replace a draft.', 'unfinished'), /Draft unfinished@1 exists/);
  await assert.rejects(keep('Missing reference.', 'unresolved', '--uses', 'unknown@1'), /No such revision/);
  assert.equal((await cli(root, run, 'show', 'handoff')).ref, method.ref);
  await writeFile(join(root, 'draft note.md'), guide);
  const fromFile = await cliInput(root, run, 'not from stdin', 'keep', 'file-note', '--summary', 'From a file', '--file', 'draft note.md');
  assert.equal(await readFile(join(root, fromFile.path, 'README.md'), 'utf8'), guide);
  await assert.rejects(cli(root, run, 'keep', 'directory', '--summary', 'File required', '--file', '.'), /regular file/);
});

test('publishing warns about broad triggers without persisting warnings or disabling matches', async t => {
  const { root, run } = await install(t);
  const saved = await cliInput(root, run, 'Guide.', 'keep', 'broad', '--summary', 'Look up diagnostics',
    '--on', 'BuG', '--on', '修复', '--on', 'DB', '--on', '复核', '--error', 'Error', '--error', 'RangeError: quota too small');
  assert.equal(saved.warnings.length, 4);
  for (const value of ['BuG', '修复', 'DB', 'Error']) {
    assert.ok(saved.warnings.some(w => w.includes(JSON.stringify(value))));
  }
  const shown = await cli(root, run, 'show', saved.ref);
  assert.equal(shown.warnings, undefined);
  assert.deepEqual(shown.card.on, ['BuG', '修复', 'DB', '复核']);
  assert.equal((await cli(root, run, 'find', '--auto', 'bug')).matches[0].ref, saved.ref);
  const draft = await cli(root, run, 'new', 'verify', '--summary', 'Give a quick check', '--on', 'test');
  await writeFile(join(root, draft.path, 'README.md'), 'Guide.');
  await assert.rejects(cli(root, run, 'publish', 'verify'), /publish verify@N --note 'evidence and limits'/);
  await assert.rejects(cli(root, run, 'publish', draft.draft), /publish verify@1 --note 'evidence and limits'/);
  const published = await cli(root, run, 'publish', draft.draft, '--note', 'Checked.');
  assert.match(published.warnings[0], /--on "test"/);
  await assert.rejects(cli(root, run, 'retire', published.ref), /retire verify@1 --note 'why it no longer applies'/);
  const narrow = await cliInput(root, run, 'Guide.', 'keep', 'narrow', '--summary', 'Check quota', '--error', 'quota too small');
  assert.equal(narrow.warnings, undefined);
});

test('installed find searches diagnostic metadata and can simulate a failed Bash result without running a command', async t => {
  const { root, run } = await install(t);
  const { ref } = await cliInput(root, run, 'Check a networking failure that has already been observed.',
    'keep', 'connection-note', '--summary', 'A troubleshooting note', '--error', 'ECONNRESET', '--error', 'socket closed');
  const find = async (...args) => (await cli(root, run, 'find', ...args)).matches.map(x => x.ref);
  assert.deepEqual(await find('ECONNRESET'), [ref]);
  assert.deepEqual(await find('econnreset'), [ref]);
  assert.deepEqual(await find('ECONNRESET', '--auto'), []);
  assert.deepEqual(await find('--auto', '--error', 'Error: read ECONNRESET'), [ref]);
  assert.deepEqual(await find('--auto', '--error', 'econnreset', '--error', 'socket closed unexpectedly'), [ref]);
  assert.deepEqual(await find('--auto', '--error', 'Error: read econnreset'), []);
  assert.deepEqual(await find('--auto', '--error', 'socket', '--error', ' closed'), []);
  assert.deepEqual(await find('--auto', '--source', 'ECONNRESET'), []);
});

test('installation and workshop refuse implicit writes through linked directories', async t => {
  const root = await project(t);
  const other = await project(t);
  await symlink(other, join(root, '.agents'), 'dir');
  await assert.rejects(cli(root, installer, root), /not a link/);
  await assert.rejects(readFile(join(other, 'skills/reactrell/SKILL.md')), { code: 'ENOENT' });
  await symlink(other, join(root, '.actrell'), 'dir');
  await assert.rejects(cli(root, join(repo, 'skills/reactrell/run.mjs'), 'new', 'thing', '--summary', 'Test'), /not a link/);
});

test('Pi 1.12 discovers the installed Skill and command only in a trusted project (offline RPC)',
  { skip: !process.env.REACTRELL_TEST_PI }, async t => {
    const { root } = await install(t, '--pi');
    const agent = join(root, 'agent-dir');
    await mkdir(agent);
    const request = JSON.stringify({ id: 'check', type: 'get_commands' }) + '\n';
    for (const trusted of [true, false]) {
      const call = exec(process.env.REACTRELL_TEST_PI,
        ['--offline', trusted ? '--approve' : '--no-approve', '--no-mcp', '--no-session', '--agent-dir', agent, '--mode', 'rpc'],
        { cwd: root, timeout: 15000 });
      call.child.stdin.end(request);
      const { stdout } = await call;
      const response = stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).find(row => row.id === 'check');
      assert.equal(response?.success, true);
      const names = response.data.commands.map(command => command.name);
      assert.equal(names.includes('reactrell'), trusted);
      assert.equal(names.includes('skill:reactrell'), trusted);
    }
  });

test('installed Pi hooks suggest matching cards in a new run without executing, forcing turns, or changing results', async t => {
  const { root, run } = await install(t, '--pi');
  const draft = await cli(root, run, 'new', 'history-check', '--summary', 'Check request independence', '--on', '缓存串值',
    '--signal', 'cache.set(', '--path', 'src/**/quote.js', '--avoid', 'intentional history dependence');
  await writeFile(join(root, draft.path, 'README.md'), 'Compare output before and after a particular prior request.');
  const marker = join(root, 'ran');
  await writeFile(join(root, draft.path, 'method.mjs'), `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, '')`);
  const { ref } = await cli(root, run, 'publish', draft.draft, '--note', 'Saved a useful observation method.');
  const { default: extension } = await import(pathToFileURL(join(root, '.pi/extensions/reactrell/index.ts')));
  const hooks = {}, commands = {};
  const start = () => extension({ on: (name, handler) => { hooks[name] = handler; }, registerCommand: (name, command) => { commands[name] = command; } });
  start();
  const notices = [], statuses = [];
  const ctx = { cwd: root, isProjectTrusted: () => true,
    ui: { notify: value => notices.push(value), setStatus: (name, value) => statuses.push([name, value]) } };
  await hooks.session_start({}, ctx);
  assert.deepEqual(statuses.at(-1), ['reactrell', 'reActrell · 1 cards · ready']);
  await commands.reactrell.handler('', ctx);
  assert.match(notices[0], /history-check@1/);
  const begin = (prompt, options = {}) => hooks.before_agent_start({ messageType: 'user', prompt }, { ...ctx, ...options });
  assert.equal(await begin('缓存串值', { isProjectTrusted: () => false }), undefined);
  assert.match((await begin('请看一下缓存串值')).message.content, /history-check@1/);
  assert.equal(await begin('让报价接口快一点'), undefined);
  assert.match(statuses.at(-1)[1], /no match/);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /tool observations: 0.*\nprompt: 0 candidates/);
  assert.doesNotMatch(notices.at(-1), /让报价接口快一点/);
  const event = { toolName: 'write', input: { path: 'src/route.js', content: 'cache.set(key, secretValue)' } };
  const boundary = { outcome: 'completed', entries: [{ type: 'custom', customType: 'other', data: {} }], toolResults: [{}] };
  assert.equal(await hooks.tool_result({ ...event, isError: true }, ctx), undefined);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  assert.equal(await hooks.tool_result({ ...event, input: { ...event.input, path: '../outside.js' } }, ctx), undefined);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  assert.equal(await hooks.tool_result(event, ctx), undefined);
  const result = hooks.turn_end(boundary, ctx);
  assert.equal(result.continue, undefined);
  assert.equal(result.entries[0], boundary.entries[0]);
  assert.match(statuses.at(-1)[1], /1 hints handed off/);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /1 handed off/);
  assert.doesNotMatch(notices.at(-1), /secretValue/);
  assert.equal(result.entries[1].type, 'custom_message');
  assert.match(result.entries[1].content, /history-check@1/);
  const hintItems = message => JSON.parse(message.content.split('\n').at(-1));
  assert.deepEqual(hintItems(result.entries[1])[0].via, ['cache.set(']);
  assert.equal(hintItems(result.entries[1])[0].avoid, 'intentional history dependence');
  assert.equal(hintItems(result.entries[1])[0].guide, '.actrell/history/history-check/1/files/README.md');
  assert.doesNotMatch(result.entries[1].content, /secretValue/);
  await hooks.tool_result({ toolName: 'read', input: { path: 'src/quote.js' } }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  hooks.agent_settled();
  start();
  await begin('让报价接口快一点');
  await hooks.tool_result({ toolName: 'read', input: { path: 'src/quote.js' } }, ctx);
  assert.deepEqual(hintItems(hooks.turn_end(boundary, ctx).entries[1])[0].via, ['src/**/quote.js']);

  const diagnostic = await cliInput(root, run, 'Check when the cache is written.', 'keep', 'failure-check',
    '--summary', 'Review cache output', '--error', 'RangeError: quota too small');
  const readResult = { toolName: 'read', input: { path: 'src/route.js' }, content: [{ type: 'text', text: 'cache.set(key, hidden)' }] };
  assert.equal(await begin('让报价接口快一点'), undefined);
  await hooks.tool_result({ ...readResult, content: [{ type: 'text', text: ' '.repeat(50_000) + readResult.content[0].text }] }, ctx);
  const beforeEdit = hooks.turn_end(boundary, ctx);
  assert.match(beforeEdit?.entries[1]?.content ?? '', /history-check@1/);
  assert.doesNotMatch(beforeEdit.entries[1].content, /hidden/);
  assert.equal(await begin('让报价接口快一点'), undefined);
  await hooks.tool_result({ ...readResult, input: { path: '../external.js' } }, ctx);
  await hooks.tool_result({ ...readResult, isError: true }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);

  const bash = { toolName: 'bash', isError: true, input: { command: 'unused' },
    content: [{ type: 'text', text: 'RangeError: quota too small (private logs) cache.set(' }] };
  assert.equal(await begin('让报价接口快一点'), undefined);
  await hooks.tool_result({ ...bash, isError: false }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  await hooks.tool_result(bash, ctx);
  const errorLead = hooks.turn_end(boundary, ctx);
  assert.match(errorLead?.entries[1]?.content ?? '', /failure-check@1/);
  assert.deepEqual(hintItems(errorLead.entries[1])[0].via, ['RangeError: quota too small']);
  assert.equal(Object.hasOwn(hintItems(errorLead.entries[1])[0], 'avoid'), false);
  assert.doesNotMatch(errorLead.entries[1].content, /history-check@1|private logs/);
  assert.equal(await begin('让报价接口快一点'), undefined);
  await hooks.tool_result({ ...bash, content: [], input: { command: 'RangeError: quota too small' },
    structuredContent: { output: 'RangeError: quota too small' }, details: { fullOutputPath: 'ignored' } }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  await cli(root, run, 'mute', diagnostic.ref);

  const outside = await project(t);
  const alias = join(outside, 'linked-project');
  await symlink(root, alias, 'dir');
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src', 'quote.js'), '');
  await symlink(outside, join(root, 'src', 'escape'), 'dir');
  await symlink(join(root, 'not-yet'), join(root, 'src', 'dangling'), 'dir');
  const read = path => ({ toolName: 'read', input: { path } });
  for (const [cwd, path] of [[alias, join(root, 'src/quote.js')], [root, join(alias, 'src/quote.js')], [alias, 'src/quote.js']]) {
    const host = { ...ctx, cwd };
    await begin('让报价接口快一点', { cwd });
    await hooks.tool_result(read(path), host);
    assert.match(hooks.turn_end(boundary, host)?.entries[1]?.content ?? '', /history-check@1/, `${cwd} → ${path}`);
  }
  await begin('让报价接口快一点');
  await hooks.tool_result(read('src/escape/quote.js'), ctx);
  await hooks.tool_result(read('src/dangling/quote.js'), ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  assert.deepEqual((await cli(root, run, 'find', '', '--auto', '--path', join(alias, 'src/quote.js'))).matches.map(x => x.ref), [ref]);
  assert.deepEqual((await cli(root, run, 'find', '', '--auto', '--path', join(alias, 'src/another/new/quote.js'))).matches.map(x => x.ref), [ref]);
  assert.deepEqual((await cli(root, run, 'find', '', '--auto', '--path', 'src/escape/quote.js')).matches, []);
  assert.deepEqual(await cli(root, run, 'mute', ref), { ref, muted: true });
  assert.equal(await begin('缓存串值'), undefined);
  await hooks.tool_result(event, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  assert.deepEqual((await cli(root, run, 'find', '缓存串值')).matches.map(r => r.ref), [ref]);
  assert.deepEqual((await cli(root, run, 'show', ref)).revisions, [ref]);
  assert.deepEqual(await cli(root, run, 'unmute', ref), { ref, muted: false });
  assert.match((await begin('缓存串值')).message.content, /history-check@1/);
  assert.deepEqual(await cli(root, run, 'unmute', ref), { ref, muted: false });

  for (const large of [
    { ...event, input: { path: 'src/route.js', content: ' '.repeat(33000) + 'cache.set(key, value)' } },
    { toolName: 'edit', input: { path: 'src/route.js', edits: [
      ...Array.from({ length: 33 }, () => ({ newText: ' '.repeat(1100) })), { newText: 'cache.set(key, value)' },
    ] } },
  ]) {
    assert.equal(await begin('让报价接口快一点'), undefined);
    await hooks.tool_result(large, ctx);
    assert.match(hooks.turn_end(boundary, ctx)?.entries[1]?.content ?? '', /history-check@1/);
  }
  const loose = await cliInput(root, run, 'Check for old data with independent requests.', 'keep', 'loose',
    '--summary', '并发请求 错读旧数据', '--on', '缓存串值', '--nearby');
  assert.match((await begin('并发请求读到别人的旧数据')).message.content, /loose@1.*weak lexical lead/);
  assert.doesNotMatch((await begin('缓存串值')).message.content, /weak lexical lead/);
  await cli(root, run, 'mute', loose.ref);
  assert.equal(await begin('并发请求读到别人的旧数据'), undefined);
  await cli(root, run, 'retire', loose.ref, '--note', 'Not applicable.');
  await cli(root, run, 'retire', ref, '--note', 'No longer applicable.');
  assert.equal(await begin('缓存串值'), undefined);
  await assert.rejects(readFile(marker), { code: 'ENOENT' });
});

test('Pi keeps a late diagnostic slot after linked prompt hits and does not treat editing as recovery', async t => {
  const { root, run } = await install(t, '--pi');
  const save = (name, ...flags) => cliInput(root, run, 'Guide.', 'keep', name, '--summary', name, ...flags);
  await save('base', '--on', 'quote');
  await save('limit', '--limits', 'base@1');
  await save('other', '--on', 'quote', '--path', 'src/**');
  await save('locale', '--error', 'Locale mismatch');
  const { default: extension } = await import(pathToFileURL(join(root, '.pi/extensions/reactrell/index.ts')));
  const hooks = {};
  extension({ on: (name, handler) => { hooks[name] = handler; }, registerCommand() {} });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { notify() {} } };
  const prompt = await hooks.before_agent_start({ messageType: 'user', prompt: 'quote' }, ctx);
  assert.match(prompt.message.content, /base@1.*limits.*limit@1/);
  assert.doesNotMatch(prompt.message.content, /other@1/);
  const boundary = () => hooks.turn_end({ outcome: 'completed', entries: [], toolResults: [{}] }, ctx);
  // Diagnostics win within a batch, regardless of the callback order.
  await hooks.tool_result({ toolName: 'read', input: { path: 'src/quote.js' } }, ctx);
  await hooks.tool_result({ toolName: 'bash', isError: true, content: [{ type: 'text', text: 'Locale mismatch' }] }, ctx);
  assert.match(boundary().entries[0].content, /locale@1/);
  await hooks.tool_result({ toolName: 'write', input: { path: 'src/quote.js', content: 'x' } }, ctx);
  assert.equal(boundary(), undefined);
});

test('published cards do not inherit prompt wording, task headings or successful Bash output', async t => {
  const { root, run } = await install(t, '--pi');
  const { default: extension } = await import(pathToFileURL(join(root, '.pi/extensions/reactrell/index.ts')));
  const hooks = {};
  extension({ on(name, handler) { hooks[name] = handler; }, registerCommand() {} });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { notify() {} } };
  const begin = prompt => hooks.before_agent_start({ messageType: 'user', prompt }, ctx);
  const sheet = { toolName: 'read', input: { path: 'task.md' }, content: [{ type: 'text', text: '# Inventory reconciliation' }] };
  await begin('Warehouse accounting: read task.md');
  await hooks.tool_result(sheet, ctx);
  const receipt = await cliInput(root, run, 'Guide.', 'keep', 'audit', '--summary', 'Check counts', '--on', 'audit stock');
  await hooks.tool_result({ toolName: 'bash', isError: false, content: [{ type: 'text', text: JSON.stringify(receipt) }] }, ctx);
  await assert.rejects(readFile(join(root, '.actrell/recall', receipt.ref, 'keys.json')), { code: 'ENOENT' });
  assert.equal(await begin('Warehouse accounting: read task.md'), undefined);
  await hooks.tool_result(sheet, ctx);
  assert.equal(hooks.turn_end({ outcome: 'completed', entries: [], toolResults: [{}] }, ctx), undefined);
  assert.match((await begin('audit stock')).message.content, /audit@1/);
});

test('Pi hooks use situations, negative triggers, a one-time save note and local usage metadata', async t => {
  const { root, run } = await install(t, '--pi');
  await cliInput(root, run, '解释全部样本不等于穷尽全部解。', 'keep', 'coverage-need', '--need',
    '--summary', '验收检查是否漏掉某类解', '--when', 'edited-cleanly');
  await cliInput(root, run, '累计器结果必然依赖前序请求。', 'keep', 'accumulator', '--summary', '对比请求历史',
    '--on', '缓存串值', '--not-on', '累计器', '--signal', 'cacheRead', '--not-when', 'after-failure');
  const { default: extension } = await import(pathToFileURL(join(root, '.pi/extensions/reactrell/index.ts')));
  const hooks = {};
  extension({ on: (name, handler) => { hooks[name] = handler; }, registerCommand: () => {} });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { notify: () => {} } };
  const begin = prompt => hooks.before_agent_start({ messageType: 'user', prompt }, ctx);
  const boundary = { outcome: 'completed', entries: [], toolResults: [{}] };
  const read = { toolName: 'read', input: { path: 'src/route.js' }, content: [{ type: 'text', text: 'cacheRead()' }] };
  const write = { toolName: 'write', input: { path: 'src/route.js', content: 'export const x = 1;' } };
  await begin('这里是累计器');
  await hooks.tool_result(read, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  await begin('检查路由');
  await hooks.tool_result(read, ctx);
  await hooks.tool_result(write, ctx);
  await hooks.tool_result({ toolName: 'bash', isError: true }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);
  await begin('调整路由');
  await hooks.tool_result(write, ctx);
  const edited = hooks.turn_end(boundary, ctx);
  assert.match(edited?.entries[0]?.content ?? '', /coverage-need@1.*"via":\["edited-cleanly"\]/);
  await hooks.tool_result({ toolName: 'edit', input: { path: 'src/route.js', edits: [{ newText: 'export const x = 2;' }] } }, ctx);
  const again = hooks.turn_end(boundary, ctx);
  assert.equal(again.entries[0].customType, 'reactrell.note');
  const note = again.entries[0].content;
  assert.match(note, /--path, --signal, --error or --when/);
  assert.doesNotMatch(note, /--file|NOTE\.md/);
  const command = note.split('\n').slice(1).join('\n').replace('keep NAME', 'keep example');
  assert.match(command, /<<'RA_NOTE'/);
  const { stdout } = await exec('sh', ['-c', command], { cwd: root });
  const kept = JSON.parse(stdout);
  assert.match(await readFile(join(root, kept.path, 'README.md'), 'utf8'), /^Applies when \/ skip when:/);
  await assert.rejects(readFile(join(root, 'NOTE.md')), { code: 'ENOENT' });
  await hooks.tool_result({ toolName: 'edit', input: { path: 'src/route.js', edits: [{ newText: 'export const x = 3;' }] } }, ctx);
  assert.equal(hooks.turn_end(boundary, ctx), undefined);

  assert.equal(await begin('这里是累计器，缓存串值有问题'), undefined);
  assert.equal((await begin('缓存串值有问题')).message.content.includes('accumulator@1'), true);

  const hinted = (await cli(root, run, 'usage')).refs.find(r => r.ref === 'coverage-need@1');
  assert.deepEqual(hinted, { ref: 'coverage-need@1', hints: 1, nearby: 0, reads: 0 });
  await hooks.tool_result({ toolName: 'read', input: { path: '.actrell/history/coverage-need/1/files/README.md' } }, ctx);
  assert.equal((await cli(root, run, 'usage')).refs.find(r => r.ref === 'coverage-need@1').reads, 1);
  assert.doesNotMatch(await readFile(join(root, '.actrell/usage.jsonl'), 'utf8'), /路由|累计器|解释/);
});
