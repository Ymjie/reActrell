import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import piExtension from '../skills/reactrell/hosts/pi.ts';
import { CAPTURE_NOTE } from '../skills/reactrell/lib/hint.mjs';
import { card } from '../skills/reactrell/lib/match.mjs';
import { CAPTURE_BATCH_THRESHOLD, CAPTURE_CALL_THRESHOLD, HINT_BYTES } from '../skills/reactrell/lib/policy.mjs';
import { Request } from '../skills/reactrell/lib/request.mjs';
import { cli, cliInput, exec, project, repo } from './util.mjs';

const run = join(repo, 'skills/reactrell/run.mjs');
const hook = join(repo, 'skills/reactrell/hosts/hook.mjs');
const finish = req => { req.completeWork(); return req.flush(); };
const record = (name, fields) => ({ ref: `${name}@1`, card: card({ summary: name, ...fields }) });

function commandHost(root, host, request = 'request') {
  return async (hook_event_name, fields = {}) => {
    const call = exec(process.execPath, [hook, host], { cwd: root, timeout: 10000 });
    call.child.stdin.end(JSON.stringify({ session_id: 'session', [host === 'claude' ? 'prompt_id' : 'turn_id']: request,
      hook_event_name, ...fields }));
    const { stdout } = await call;
    if (!stdout) return undefined;
    const output = JSON.parse(stdout).hookSpecificOutput;
    assert.equal(output.hookEventName, hook_event_name);
    return output.additionalContext;
  };
}

const unknownTool = (n, tool_response) => ({ tool_name: 'other_tool', tool_use_id: `call-${n}`, tool_response });
const boundary = (send, host, tools) => host === 'claude' ? send('PostToolBatch', { tool_calls: tools }) : send('PostToolUse', tools[0]);

for (const [host, threshold] of [['claude', CAPTURE_BATCH_THRESHOLD], ['codex', CAPTURE_CALL_THRESHOLD]]) {
  test(`${host}: empty project counts any completed ${host === 'claude' ? 'batch' : 'tool'} once and offers only on threshold`, async t => {
    const root = await project(t);
    const send = commandHost(root, host);
    assert.equal(await send('UserPromptSubmit', { prompt: 'private prompt' }), undefined);
    for (let i = 1; i <= threshold + 1; i++) {
      const tools = [unknownTool(i, 'private output')];
      if (host === 'claude') tools.push(unknownTool(`parallel-${i}`, 'private parallel output'));
      assert.equal(await boundary(send, host, tools), i === threshold ? CAPTURE_NOTE : undefined);
      if (i === 1) assert.equal(await boundary(send, host, [...tools].reverse()), undefined);
    }
    const dir = join(root, '.actrell/hook-state');
    const sessionFile = (await readdir(dir)).find(name => {
      try { return !JSON.parse(readFileSync(join(dir, name), 'utf8')).request; } catch { return false; }
    });
    const sessionState = JSON.parse(await readFile(join(dir, sessionFile), 'utf8'));
    assert.equal(sessionState.workUnits, threshold + 1);
    assert.equal(sessionState.activated, true);
    assert.doesNotMatch(await readFile(join(dir, sessionFile), 'utf8'), /private|call-1|other_tool/);
    const next = commandHost(root, host, 'next-request');
    await next('UserPromptSubmit', { prompt: 'next work' });
    for (let i = 1; i < threshold; i++) assert.equal(await boundary(next, host, [unknownTool(i)]), undefined);
  });

  test(`${host}: real keep, new and publish receipts suppress capture in their own requests`, async t => {
    const root = await project(t);
    for (const operation of ['keep', 'new', 'publish']) {
      const send = commandHost(root, host, operation);
      await send('UserPromptSubmit', { prompt: 'unrelated work' });
      const receipt = operation === 'publish'
        ? await cli(root, run, 'publish', 'pending@1', '--note', 'Now supported independently.')
        : await cliInput(root, run, 'Scope / check / limits.', operation, operation === 'keep' ? 'sure' : 'pending',
          '--summary', 'Local method', '--file', '-');
      const result = host === 'claude' ? [{ type: 'text', text: JSON.stringify(receipt) }] : { output: JSON.stringify(receipt) };
      await boundary(send, host, [unknownTool(1, result)]);
      for (let i = 2; i <= threshold + 1; i++) assert.equal(await boundary(send, host, [unknownTool(i)]), undefined);
    }
  });
}

test('Claude batch ignores capture receipts inside failed tool responses', async t => {
  const root = await project(t);
  const send = commandHost(root, 'claude');
  await send('UserPromptSubmit', { prompt: 'capture optional' });
  const receipt = await cli(root, run, 'new', 'pending', '--summary', 'Potential method');
  const output = JSON.stringify(receipt);
  assert.equal(await boundary(send, 'claude', [
    unknownTool(1, { is_error: true, output }), { ...unknownTool(2, output), is_error: true },
  ]), undefined);
  assert.equal(await boundary(send, 'claude', [unknownTool(3)]), undefined);
  assert.equal(await boundary(send, 'claude', [unknownTool(4)]), CAPTURE_NOTE);
});

for (const [host, threshold] of [['claude', CAPTURE_BATCH_THRESHOLD], ['codex', CAPTURE_CALL_THRESHOLD]]) {
  test(`${host}: workshop-only reads do not advance capture, but still record guide usage`, async t => {
    const root = await project(t);
    const saved = await cliInput(root, run, 'Guide.', 'keep', 'known', '--summary', 'Known method', '--on', 'known method');
    const guide = join(root, saved.path, 'README.md');
    const send = commandHost(root, host);
    await send('UserPromptSubmit', { prompt: 'review this' });
    for (let i = 0; i < 2; i++) {
      const event = { ...unknownTool(`read-${i}`), tool_name: host === 'claude' ? 'Read' : 'read_file', tool_input: { file_path: guide } };
      if (host === 'claude') await send('PostToolUse', event);
      assert.equal(await boundary(send, host, [event]), undefined);
    }
    const usage = await cli(root, run, 'usage');
    assert.equal(usage.refs[0].readsWithoutHint, 2);
    for (let i = 1; i <= threshold; i++) {
      const calls = [unknownTool(i)];
      if (host === 'claude') calls.push({ ...unknownTool(`mixed-${i}`), tool_name: 'Read', tool_input: { file_path: guide } });
      assert.equal(await boundary(send, host, calls), i === threshold ? CAPTURE_NOTE : undefined);
    }
  });
}

for (const allExcluded of [false, true]) {
  test(`command tools do not scan recall history when ${allExcluded ? 'all records are excluded' : 'the prompt starts with an empty library'}`, async t => {
    const root = await project(t);
    if (allExcluded) await cliInput(root, run, 'Guide.', 'keep', 'known', '--summary', 'Known method', '--on', 'repeated prompt', '--not-on', 'excluded');
    const send = commandHost(root, 'codex');
    assert.equal(await send('UserPromptSubmit', { prompt: 'excluded repeated prompt' }), undefined);
    const history = join(root, '.actrell/history');
    if (allExcluded) await rename(history, `${history}-original`);
    // A scan would throw on this non-directory and prevent the tool hook from saving state.
    await writeFile(history, 'A non-directory deliberately installed after the prompt.');
    for (let i = 1; i <= CAPTURE_CALL_THRESHOLD; i++) {
      assert.equal(await boundary(send, 'codex', [unknownTool(i)]), i === CAPTURE_CALL_THRESHOLD ? CAPTURE_NOTE : undefined);
    }
  });
}

test('capture does not reserve a recall slot, reorder hits or trim them to fit', () => {
  const recalls = ['a', 'b', 'c'].map(name => record(name, { paths: ['src/**'] }));
  const req = new Request(recalls), short = new Request(recalls);
  assert.equal(req.start('nothing related').captureText, undefined);
  for (let i = 1; i < CAPTURE_BATCH_THRESHOLD; i++) assert.equal(finish(req).captureText, undefined);
  for (const r of [req, short]) r.observe({ path: 'src/file', read: true });
  const result = finish(req);
  assert.deepEqual(result.hits, finish(short).hits);
  assert.equal(result.usage.length, 3);
  assert.equal(result.captureText, CAPTURE_NOTE);
  assert.ok(Buffer.byteLength(`${result.text}\n\n${result.captureText}`) <= HINT_BYTES);
  assert.equal(finish(req).captureText, undefined);
});

test('capture waits for the next completed work unit when recall alone is near 4 KiB', () => {
  const errors = ['界'.repeat(120), '語'.repeat(120)];
  const names = ['a'.repeat(48), 'b'.repeat(48)];
  const records = names.map(name => record(name, { summary: '明'.repeat(180), avoid: '禁'.repeat(160), errors }));
  const req = new Request(records);
  for (let i = 1; i < CAPTURE_BATCH_THRESHOLD; i++) finish(req);
  req.observe({ failed: true, diagnostic: errors });
  const first = finish(req);
  assert.equal(first.hits.length, 2);
  assert.ok(Buffer.byteLength(first.text) <= HINT_BYTES);
  assert.ok(Buffer.byteLength(`${first.text}\n\n${CAPTURE_NOTE}`) > HINT_BYTES);
  assert.equal(first.captureText, undefined);
  assert.equal(req.explanation.decisions.at(-1).capture, 'deferred-bytes');
  assert.equal(req.state.captureHintShown, false);
  assert.equal(req.flush({ offerCapture: false }).captureText, undefined);
  assert.equal(req.explanation.decisions.at(-1).capture, 'skipped');
  assert.equal(finish(req).captureText, CAPTURE_NOTE);
  assert.equal(req.explanation.decisions.at(-1).capture, 'offered');
  assert.equal(finish(req).captureText, undefined);
});

test('drafts are discoverable only by manual lookup; triggerless publications stay manual', async t => {
  const root = await project(t);
  const created = await cliInput(root, run, 'Applies when: uncertain.\nCheck: compare.\nSkip when: known.',
    'new', 'candidate', '--summary', 'candidate workflow', '--on', 'candidate workflow', '--file', '-');
  assert.match(await readFile(join(root, created.path, 'README.md'), 'utf8'), /Skip when: known/);
  assert.deepEqual((await cli(root, run, 'list')).drafts.map(d => d.ref), [created.draft]);
  assert.deepEqual((await cli(root, run, 'find', 'candidate workflow')).drafts.map(d => d.ref), [created.draft]);
  assert.deepEqual(await cli(root, run, 'find', '--auto', 'candidate workflow'), { matches: [], errors: [] });
  const plain = await cliInput(root, run, 'Known scope, check and limits.', 'keep', 'manual', '--summary', 'manual workflow');
  assert.equal(plain.manualOnly, true);
  assert.equal((await cli(root, run, 'find', 'manual workflow')).matches[0].ref, plain.ref);
  assert.deepEqual((await cli(root, run, 'find', '--auto', 'manual workflow')).matches, []);
  await cli(root, run, 'publish', created.draft, '--note', 'Retained evidence and limits.');
  assert.equal((await cli(root, run, 'find', '--auto', 'candidate workflow')).matches[0].ref, created.draft);
  assert.deepEqual((await cli(root, run, 'list')).drafts, []);
  const linked = await cliInput(root, run, 'Explicit-only amendment.', 'keep', 'linked', '--summary', 'amendment', '--limits', created.draft, '--manual-only');
  assert.equal(linked.manualOnly, true);
  assert.equal((await cli(root, run, 'find', '--auto', 'candidate workflow')).matches[0].updates, undefined);
  assert.equal((await cli(root, run, 'find', 'candidate workflow')).matches[0].updates[0].ref, linked.ref);
});

test('Pi counts completed tool batches, exposes watching/offered/saved only to the user and preserves existing entries', async t => {
  const root = await project(t);
  const events = {}, commands = {}, statuses = [], notices = [];
  piExtension({ on: (name, handler) => { events[name] = handler; }, registerCommand: (name, command) => { commands[name] = command; } });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { setStatus: (_, text) => statuses.push(text), notify: text => notices.push(text) } };
  const begin = () => events.before_agent_start({ messageType: 'user', prompt: 'private wording' }, ctx);
  const entries = [{ existing: true }];
  const end = (turnIndex, outcome = 'completed', toolResults = [{}, {}, {}]) => events.turn_end({ turnIndex, outcome, entries, toolResults }, ctx);
  assert.equal(await begin(), undefined);
  assert.equal(end(0, 'aborted'), undefined);
  assert.equal(end(1, 'completed', []), undefined);
  assert.equal(end(2), undefined);
  assert.equal(end(2), undefined);
  const guide = { toolName: 'read', toolCallId: 'guide', input: { path: '.actrell/history/old/1/files/README.md' } };
  await events.tool_result(guide, ctx);
  assert.equal(end(7, 'completed', [guide]), undefined);
  assert.match(statuses.at(-1), /cap watching \(1\/3\)/);
  const mixedGuide = { ...guide, toolCallId: 'mixed-guide' };
  await events.tool_result(mixedGuide, ctx);
  assert.equal(end(3, 'completed', [mixedGuide, { toolCallId: 'project-work' }]), undefined);
  assert.match(statuses.at(-1), /0c·0d cap watching \(2\/3\)/);
  const offer = end(4);
  assert.deepEqual(offer.entries, [...entries, { type: 'custom_message', customType: 'reactrell.capture', display: true, content: CAPTURE_NOTE }]);
  assert.match(statuses.at(-1), /cap active/);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /tools:.*; capture: offered\./);
  assert.equal(end(5), undefined);
  const save = await cli(root, run, 'new', 'rough', '--summary', 'pending');
  const content = [{ type: 'text', text: JSON.stringify(save) }];
  await events.tool_result({ toolName: 'other_tool', content }, ctx);
  assert.equal(end(6), undefined);
  assert.match(statuses.at(-1), /0c·1d cap saved/);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /0c·1d cap saved/);
  assert.doesNotMatch(notices.at(-1), /private wording/);
  await commands.reactrell.handler('', ctx);
  assert.match(notices.at(-1), /\[draft\] rough@1 · pending/);
  await begin();
  await events.tool_result({ toolName: 'other_tool', content }, ctx);
  for (let i = 0; i < CAPTURE_BATCH_THRESHOLD; i++) assert.equal(end(i), undefined);
});

test('Pi resets session capture state when the project root changes', async t => {
  const rootA = await project(t);
  const rootB = await project(t);
  const events = {}, statuses = [];
  piExtension({ on: (name, handler) => { events[name] = handler; }, registerCommand() {} });
  const ctxA = { cwd: rootA, isProjectTrusted: () => true, ui: { setStatus: (_, text) => statuses.push(text), notify() {} } };
  const begin = cwd => events.before_agent_start({ messageType: 'user', prompt: 'work' }, { ...ctxA, cwd });
  const end = (cwd, i, toolResults = [{}, {}, {}]) => events.turn_end({ turnIndex: i, outcome: 'completed', entries: [], toolResults }, { ...ctxA, cwd });
  await begin(rootA);
  for (let i = 0; i < CAPTURE_BATCH_THRESHOLD + 1; i++) end(rootA, i);
  assert.match(statuses.at(-1), /cap active/);
  await begin(rootB);
  assert.match(statuses.at(-1), /cap watching \(0\/3\)/);
  await events.session_shutdown({}, ctxA);
});
