import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import piExtension from '../skills/reactrell/hosts/pi.ts';
import { handle } from '../skills/reactrell/hosts/claude.mjs';
import { Workshop } from '../skills/reactrell/lib/workspace.mjs';
import { project } from './util.mjs';

const context = { runner: 'ra' };
const refs = text => text ? JSON.parse(text.split('\n').at(-1)).map(hit => hit.ref) : [];

async function setup(t) {
  const root = await project(t);
  const w = new Workshop(root);
  const save = (name, fields) => w.keep(name, 'Guide.', { summary: name, ...fields });
  const send = (hook_event_name, fields = {}) => handle(root, { session_id: 'test-session', prompt_id: 'test-prompt', hook_event_name, ...fields }, context);
  const start = (prompt = 'unrelated request', fields) => send('UserPromptSubmit', { prompt, ...fields });
  const end = fields => send('PostToolBatch', fields);
  const fail = (message, fields) => send('PostToolUseFailure', { tool_name: 'Bash', tool_input: { command: 'npm test -- locale' }, error: message, ...fields });
  const use = (tool_name, tool_input, fields) => send('PostToolUse', { tool_name, tool_input, ...fields });
  return { root, w, save, send, start, end, fail, use };
}

test('Claude projects diagnostics at the next completed batch, isolated by prompt/session/agent and deduped', async t => {
  const { root, save, start, end, fail, use } = await setup(t);
  await save('failure-check', { errors: ['Locale mismatch'] });
  await save('scope', { paths: ['src/*.js'] });
  await save('repeat', { paths: ['src/retry.js'], not_when: ['repeated-failure'] });
  const event = { tool_use_id: 'unique-call' };
  assert.equal(await start(), undefined);
  assert.equal(await fail('Locale mismatch (private output)', event), undefined);
  assert.equal(await fail('Locale mismatch (private output)', event), undefined);
  assert.equal(await end({ prompt_id: 'other-prompt' }), undefined);
  assert.equal(await end({ session_id: 'other-session' }), undefined);
  assert.equal(await end({ agent_id: 'other-agent' }), undefined);
  assert.equal(await use('Read', { file_path: 'src/retry.js' }), undefined);
  assert.deepEqual(refs(await end()), ['failure-check@1', 'repeat@1', 'scope@1']);
  assert.equal(await end(), undefined);
  const dir = join(root, '.actrell', 'hook-state');
  const files = await readdir(dir);
  const state = await readFile(join(dir, files.find(file => file.endsWith('.json'))), 'utf8');
  assert.doesNotMatch(state, /private output|src\/private|npm test|unique-call|unrelated request|test-session|test-prompt/);
});

test('Claude revalidates deferred hints, and a new request cannot inherit them', async t => {
  const { w, save, start, end, fail } = await setup(t);
  await save('failure-check', { errors: ['Locale mismatch'] });
  await start();
  await fail('Locale mismatch');
  await start('next request', { prompt_id: 'next' });
  assert.equal(await end({ prompt_id: 'next' }), undefined);
  assert.equal(await end({ prompt_id: undefined }), undefined);
  await w.hints('failure-check@1', true);
  assert.equal(await end(), undefined);
  await w.hints('failure-check@1', false);
  assert.equal(await end(), undefined, 'stale observation must not be resurrected');
});

test('Claude retries need three separate batches; a changed line number is not a new failure signature', async t => {
  const { save, start, end, fail, use } = await setup(t);
  await save('quote', { errors: ['Locale mismatch'] });
  await save('rethink', { when: ['same-failure-after-edit'] });
  await start();
  await fail('Locale mismatch at spec.js:10');
  await use('Edit', { file_path: 'src/private.js' });
  assert.deepEqual(refs(await end()), ['quote@1']);
  await fail('Locale mismatch at spec.js:11');
  assert.deepEqual(refs(await end()), []);
  await use('Edit', { file_path: 'src/private.js' });
  await end();
  await fail('Locale mismatch at spec.js:12');
  assert.deepEqual(refs(await end()), ['rethink@1']);
});

test('opening an old guide presents only one direct correction, not old advice or a second hop', async t => {
  const { save, start, end, use } = await setup(t);
  await save('base', { on: ['acceptance replay'] });
  await save('limit', { limits: ['base@1'] });
  await save('counter', { contradicts: ['base@1'], not_on: ['exploratory'] });
  await save('second-hop', { contradicts: ['counter@1'] });
  await save('refinement', { refines: ['base@1'] });
  const open = fields => use('Read', { file_path: '.actrell/history/base/1/files/README.md' }, fields);
  assert.equal(await start(), undefined);
  await open();
  const hint = await end();
  assert.deepEqual(refs(hint), ['counter@1']);
  assert.match(hint, /contradicts base@1/);
  await open();
  assert.equal(await end(), undefined);
  const fresh = { prompt_id: 'fresh-prompt' };
  await start('exploratory', fresh);
  await open(fresh);
  assert.deepEqual(refs(await end(fresh)), ['limit@1']);
});

test('Pi sends an unseen correction after a guide read and rechecks its mute state', async t => {
  const { root, w, save } = await setup(t);
  await save('base', { on: ['acceptance replay'] });
  await save('limit', { limits: ['base@1'] });
  const events = {};
  piExtension({ on: (name, fn) => { events[name] = fn; }, registerCommand() {} });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { notify() {} } };
  const begin = () => events.before_agent_start({ messageType: 'user', prompt: 'review' }, ctx);
  const open = () => events.tool_result({ toolName: 'read', toolCallId: 'read-1', input: { path: '.actrell/history/base/1/files/README.md' } }, ctx);
  const end = () => events.turn_end({ outcome: 'completed', entries: [], toolResults: [{}] }, ctx);
  assert.equal(await begin(), undefined);
  await open();
  assert.deepEqual(refs(end()?.entries[0].content), ['limit@1']);
  await open();
  assert.equal(end(), undefined);
  assert.equal(await begin(), undefined);
  await w.hints('limit@1', true);
  await open();
  const captureOnly = end();
  assert.deepEqual(captureOnly.entries.map(e => e.customType ?? e.type), ['reactrell.capture']);
});

test('Pi reads source text only when an eligible card uses a code signal', async t => {
  const { root, save } = await setup(t);
  const events = {};
  piExtension({ on: (name, fn) => { events[name] = fn; }, registerCommand() {} });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { notify() {} } };
  const begin = () => events.before_agent_start({ messageType: 'user', prompt: 'review' }, ctx);
  let samples = 0;
  const read = { toolName: 'read', input: { path: 'src/cache.js' }, content: [{
    type: 'text', get text() { samples++; return 'cacheKey()'; },
  }] };
  const end = () => events.turn_end({ outcome: 'completed', entries: [], toolResults: [read] }, ctx);
  assert.equal(await begin(), undefined);
  await events.tool_result(read, ctx);
  assert.equal(end(), undefined);
  assert.equal(samples, 0);

  await save('scope', { paths: ['src/cache.js'] });
  await save('excluded-signal', { signals: ['cacheKey'], not_on: ['review'] });
  assert.equal(await begin(), undefined);
  await events.tool_result(read, ctx);
  assert.deepEqual(refs(end().entries[0].content), ['scope@1']);
  assert.equal(samples, 0);

  await save('signal', { signals: ['cacheKey'] });
  assert.equal(await begin(), undefined);
  await events.tool_result(read, ctx);
  const atThreshold = end().entries;
  assert.deepEqual(refs(atThreshold[0].content), ['scope@1', 'signal@1']);
  assert.equal(atThreshold[1].customType, 'reactrell.capture');
  assert.equal(samples, 1);
});

test('Pi status and explanation never add model messages, including before the first request', async t => {
  const { root } = await setup(t);
  const commands = {}, events = {}, statuses = [], notices = [];
  piExtension({ on: (name, fn) => { events[name] = fn; }, registerCommand: (name, value) => { commands[name] = value; } });
  const ctx = { cwd: root, isProjectTrusted: () => true, ui: { setStatus: (_, text) => statuses.push(text), notify: text => notices.push(text) } };
  assert.equal(await events.session_start({}, ctx), undefined);
  assert.match(statuses.at(-1), /0c·0d/);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /No trusted user request observed/);
  assert.equal(await events.before_agent_start({ messageType: 'user', prompt: 'do not retain me' }, ctx), undefined);
  assert.match(statuses.at(-1), /cap watching \(0\/3\)/);
  assert.equal(events.agent_settled({}, ctx), undefined);
  await commands.reactrell.handler('explain', ctx);
  assert.match(notices.at(-1), /capture: skipped/);
  assert.doesNotMatch(notices.at(-1), /do not retain me/);
  events.session_shutdown({}, ctx);
  assert.equal(statuses.at(-1), undefined);
});
