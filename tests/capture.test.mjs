import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, readdir, rename, symlink, unlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import piExtension from '../skills/reactrell/hosts/pi.ts';
import { CAPTURE_NOTE } from '../skills/reactrell/lib/hint.mjs';
import { CAPTURE_BATCH_THRESHOLD, CAPTURE_CALL_THRESHOLD, evaluateStopCapture } from '../skills/reactrell/lib/policy.mjs';
import { initialState, Request } from '../skills/reactrell/lib/request.mjs';
import { cli, cliInput, exec, project, repo } from './util.mjs';

const run = join(repo, 'skills/reactrell/run.mjs');
const hook = join(repo, 'skills/reactrell/hosts/hook.mjs');
const block = { decision: 'block', reason: CAPTURE_NOTE };
const empty = { lastTurnEditedFiles: [] };
const repeated = (n, make = () => ({ tool: 'other' })) => Array.from({ length: n }, make);
const read = path => ({ tool: 'read', path });
const write = path => ({ tool: 'write', path });
const command = (failed = false) => ({ tool: 'command', failed });
const linear = [read('private-a'), read('private-b'), write('private-a'), command(), read('private-a')];
const traces = {
  'friction-recovery': [command(true), command()],
  backtrack: [write('private-a'), write('private-a')],
  'edit-check-loop': [write('private-a'), command(), write('private-b'), command()],
  'cross-turn-revisit': [write('private-revisit')],
};

function commandHost(root, host, request = 'request', usage = false) {
  const claude = host === 'claude';
  let id = 0;
  const send = async (hook_event_name, fields = {}) => {
    const call = exec(process.execPath, [hook, host], { cwd: root, timeout: 12000,
      env: { ...process.env, REACTRELL_USAGE: usage ? '1' : '' } });
    call.child.stdin.end(JSON.stringify({ session_id: 'session', [claude ? 'prompt_id' : 'turn_id']: request,
      hook_event_name, ...fields }));
    const { stdout } = await call;
    const output = stdout ? JSON.parse(stdout) : undefined;
    if (output?.hookSpecificOutput) assert.equal(output.hookSpecificOutput.hookEventName, hook_event_name);
    return output;
  };
  function wire({ tool, path, failed, response = 'private output' }) {
    return { tool_use_id: `private-call-${++id}`, tool_name: {
      read: claude ? 'Read' : 'read_file', write: claude ? 'Edit' : 'apply_patch', command: 'Bash', other: 'other',
    }[tool], tool_input: tool === 'write' && !claude ? { command: `*** Begin Patch\n*** Update File: ${path}\n+private text\n*** End Patch` }
      : { file_path: path, command: tool === 'command' ? 'private command' : undefined }, tool_response: response,
    ...(failed ? { is_error: true, error: 'private diagnostic' } : {}) };
  }
  const observe = call => send(call.is_error ? 'PostToolUseFailure' : 'PostToolUse', call);
  const complete = (...calls) => claude ? send('PostToolBatch', { tool_calls: calls }) : send('PostToolUse', calls[0]);
  return { send, wire, observe, complete, allow: claude ? undefined : { continue: true },
    begin: () => send('UserPromptSubmit', { prompt: 'private prompt' }), stop: active => send('Stop', { stop_hook_active: active }),
    async step(...tools) {
      const calls = tools.map(wire);
      if (claude) await Promise.all(calls.map(observe));
      else assert.equal(calls.length, 1);
      return complete(...calls);
    },
  };
}

async function snapshots(root) {
  const dir = join(root, '.actrell/hook-state');
  const names = (await readdir(dir)).filter(name => name.endsWith('.json'));
  return Promise.all(names.map(async name => JSON.parse(await readFile(join(dir, name), 'utf8'))));
}

function apply(request, batches) {
  for (const tools of batches) {
    for (const { tool, path, failed } of tools) request.observe({ path, failed, wrote: tool === 'write', read: tool === 'read', command: tool === 'command' });
    request.completeWork();
    request.finishBatch();
    assert.equal(request.flush().captureText, undefined);
  }
}

test('Stop policy: each reason is independent, and every guard beats all five reasons', () => {
  const cases = { ...traces, 'deep-effort': repeated(CAPTURE_BATCH_THRESHOLD) };
  for (const [reason, steps] of Object.entries(cases)) {
    const req = new Request([]);
    apply(req, steps.map(tool => [tool]));
    const session = { lastTurnEditedFiles: reason === 'cross-turn-revisit' ? [...req.state.editedFiles] : [] };
    const args = { state: req.state, session, threshold: CAPTURE_BATCH_THRESHOLD };
    assert.deepEqual(evaluateStopCapture(args), { shouldCapture: true, reason });
    for (const guard of ['capturedInRequest', 'captureHintShown', 'lastBatchFailed']) {
      assert.equal(evaluateStopCapture({ ...args, state: { ...req.state, [guard]: true } }).shouldCapture, false, guard);
    }
    assert.equal(evaluateStopCapture({ ...args, stopHookActive: true }).shouldCapture, false);
    assert.equal(req.stop(session), CAPTURE_NOTE);
    assert.equal(req.stop(session), undefined);
  }
});

test('Stop policy: linear traces, unordered batches, and bounded edit footprints', () => {
  for (const steps of [[], linear.slice(0, 2).map(tool => [tool]), linear.map(tool => [tool]),
    [[write('a'), write('a'), command()], [command()]], [[write('a')], [write('b'), command()], [command()]],
    [[command(true)], [command(true)]]]) {
    const request = new Request([]);
    apply(request, steps);
    assert.equal(request.state.backtracked, false);
    assert.ok(request.state.editCheckCycles <= 1);
    assert.equal(request.stop({ ...empty }), undefined);
    assert.equal(request.state.captureHintShown, false);
  }
  const request = new Request([]);
  apply(request, [repeated(50, (_, i) => write(`private-${i}`))]);
  assert.equal(request.state.editedFiles.length, 32);
  assert.equal(Object.keys(request.state.lastEditBatch).length, 32);
  assert.match(request.state.editedFiles[0], /^[a-f0-9]{16}$/);
  assert.doesNotMatch(JSON.stringify(request.state), /private/);
  assert.equal(initialState().workUnits, 0);
});

for (const [host, threshold] of [['claude', CAPTURE_BATCH_THRESHOLD], ['codex', CAPTURE_CALL_THRESHOLD]]) {
  test(`${host}: real command hook emits only Stop decisions for nonlinear turns`, async t => {
    const root = await project(t);
    const cases = { empty: [], short: linear.slice(0, 2), linear, stuck: [...repeated(threshold), command(true)],
      ...traces, 'deep-effort': repeated(threshold) };
    for (const [reason, steps] of Object.entries(cases)) {
      if (reason === 'cross-turn-revisit') {
        const prior = commandHost(root, host, 'previous');
        await prior.begin();
        await prior.step(write('private-revisit'));
        assert.deepEqual(await prior.stop(false), prior.allow);
      }
      const h = commandHost(root, host, reason);
      await h.begin();
      for (const tool of steps) assert.equal(await h.step(tool), undefined, reason);
      assert.deepEqual(await h.stop(true), h.allow, reason);
      assert.deepEqual(await h.stop(false), ['empty', 'short', 'linear', 'stuck'].includes(reason) ? h.allow : block, reason);
      assert.deepEqual(await h.stop(false), h.allow); // protects even if host omits active
    }
    for (const state of await snapshots(root)) assert.doesNotMatch(JSON.stringify(state), /private/);
  });

  test(`${host}: keep, new and publish receipts suppress only their own requests`, async t => {
    const root = await project(t);
    for (const operation of ['keep', 'new', 'publish']) {
      const h = commandHost(root, host, operation);
      await h.begin();
      const receipt = operation === 'publish'
        ? await cli(root, run, 'publish', 'pending@1', '--note', 'Verified')
        : await cliInput(root, run, 'Scope / check / limits.', operation, operation === 'new' ? 'pending' : 'sure',
          '--summary', 'Local method', '--file', '-');
      const response = host === 'claude' ? [{ type: 'text', text: JSON.stringify(receipt) }] : { output: JSON.stringify(receipt) };
      await h.step(command(true));
      await h.step({ tool: 'other', response });
      assert.deepEqual(await h.stop(false), h.allow);
    }
    const h = commandHost(root, host, 'unsaved');
    await h.begin();
    await h.step(command(true));
    await h.step(command());
    assert.deepEqual(await h.stop(false), block);
  });

  test(`${host}: workshop reads do not count; opened guide augments only the Stop text`, async t => {
    const root = await project(t);
    const saved = await cliInput(root, run, 'Guide.', 'keep', 'known', '--summary', 'Known method', '--on', 'known method');
    const h = commandHost(root, host, 'request', true);
    await h.begin();
    for (let i = 0; i < 2; i++) assert.equal(await h.step(read(join(root, saved.path, 'README.md'))), undefined);
    const req = (await snapshots(root)).find(state => state.request);
    assert.equal(req.workUnits, 0);
    assert.deepEqual(req.opened, ['known@1']);
    assert.equal((await cli(root, run, 'usage')).refs[0].readsWithoutHint, 2);
    await h.step(write('private-a'));
    await h.step(write('private-a'));
    assert.match((await h.stop(false)).reason, /--limits or --contradicts/);
  });

  test(`${host}: contending tool and Stop processes preserve JSON and trigger exactly once`, async t => {
    const root = await project(t);
    const h = commandHost(root, host);
    await h.begin();
    const fixture = await readFile(new URL('./fixtures/codex-0.172.0-hook.jsonl', import.meta.url), 'utf8');
    const [, bash] = fixture.trim().split('\n').map(line => JSON.parse(line));
    const tools = repeated(24, () => ({ ...(host === 'codex' ? {
      tool_name: bash.tool_name, tool_input: bash.tool_input, tool_response: bash.tool_response,
    } : { tool_name: 'Bash', tool_input: { command: 'printf smoke' }, tool_response: { stdout: 'smoke' } }),
    tool_use_id: h.wire({ tool: 'command' }).tool_use_id }));
    await holdLock(root, host, 'request', async () => {
      const writes = Promise.all(host === 'claude' ? tools.map(h.observe) : tools.map(tool => h.complete(tool)));
      let done = false;
      const sample = (async () => {
        while (!done) {
          assert.ok((await snapshots(root)).every(state => state.schema === 3));
          await delay(10);
        }
      })();
      try { assert.ok((await writes).every(output => output === undefined)); }
      finally { done = true; await sample; }
    });
    if (host === 'claude') await Promise.all(tools.map(tool => h.complete(tool)));
    const stops = await Promise.all(repeated(12, () => h.stop(false)));
    assert.deepEqual(stops.filter(output => output?.decision), [block]);
    const states = await snapshots(root);
    const req = states.find(state => state.request);
    assert.equal(req.workUnits, tools.length);
    assert.equal(req.calls.length, tools.length);
    assert.equal(req.captureHintShown, true);
    assert.deepEqual(states.find(state => !state.request).lastTurnEditedFiles, []);
    await Promise.all(tools.map(tool => h.complete(tool)));
    assert.deepEqual(await snapshots(root), states);
  });
}

test('Claude 2.1.358: separate failure hook attests a bare batch result, even if it looks like a receipt', async t => {
  const root = await project(t);
  const h = commandHost(root, 'claude');
  const receipt = await cli(root, run, 'new', 'pending', '--summary', 'Potential method');
  await h.begin();
  const failed = h.wire({ tool: 'command', response: JSON.stringify(receipt) });
  await h.send('PostToolUseFailure', { ...failed, tool_response: undefined, error: 'Exit code 17' });
  assert.equal(await h.complete(failed), undefined); // Real batches omit is_error here.
  const [state] = await snapshots(root);
  assert.equal(state.failures, 1);
  assert.equal(state.lastBatchFailed, true);
  assert.equal(state.capturedInRequest, false);
  await h.step(command());
  assert.deepEqual(await h.stop(false), block);
});

// A real child holds the request lock past the historical 100ms timeout.
async function holdLock(root, host, request, work) {
  const release = join(root, 'release-lock');
  const worker = exec(process.execPath, ['--input-type=module', '-e', `
    import { existsSync } from 'node:fs';
    import { updateState } from ${JSON.stringify(new URL('../skills/reactrell/lib/hookstate.mjs', import.meta.url).href)};
    await updateState(process.cwd(), { host: process.argv[1], session: 'session', request: process.argv[2] }, state => {
      process.stdout.write('locked');
      const wait = new Int32Array(new SharedArrayBuffer(4));
      while (!existsSync(process.argv[3])) Atomics.wait(wait, 0, 0, 5);
      return state;
    });
  `, host, request, release], { cwd: root, timeout: 10000 });
  const ready = once(worker.child.stdout, 'data');
  try {
    assert.equal(await Promise.race([ready.then(([chunk]) => String(chunk)), worker.then(() => 'exited')]), 'locked');
    const pending = work();
    try { await delay(600); } finally { await writeFile(release, ''); }
    await pending;
  } finally {
    await writeFile(release, '');
    await worker;
  }
}

for (const allExcluded of [false, true]) test(`capture works without rescanning ${allExcluded ? 'excluded cards' : 'the empty library'}`, async t => {
  const root = await project(t);
  if (allExcluded) await cliInput(root, run, 'Guide.', 'keep', 'known', '--summary', 'Known method', '--on', 'known method', '--not-on', 'private');
  const h = commandHost(root, 'codex');
  await h.begin();
  const history = join(root, '.actrell/history');
  if (allExcluded) await rename(history, `${history}-original`);
  await writeFile(history, 'Not a directory: a scan would fail.');
  assert.equal(await h.step(write('private-file')), undefined);
  assert.equal(await h.step(write('private-file')), undefined);
  assert.deepEqual(await h.stop(false), block);
});

function piHost(root) {
  const events = {}, commands = {}, statuses = [], notices = [];
  let index = 0;
  const ctx = { cwd: root, isProjectTrusted: () => true,
    ui: { setStatus: (_, text) => statuses.push(text), notify: text => notices.push(text) } };
  piExtension({ on: (name, handler) => { events[name] = handler; }, registerCommand: (name, command) => { commands[name] = command; } });
  const begin = (cwd = root) => events.before_agent_start({ messageType: 'user', prompt: 'private prompt' }, { ...ctx, cwd });
  const stop = (options = {}, cwd = root) => events.agent_before_settle({ entries: [], outcome: 'completed', ...options }, { ...ctx, cwd });
  async function step(tools, cwd = root) {
    const results = tools.map(({ tool, path, failed, response }, i) => ({ toolCallId: `${index}-${i}`,
      toolName: tool === 'command' ? 'bash' : tool, input: { path, command: 'private command' }, isError: failed,
      content: [{ type: 'text', text: response ?? 'private output' }] }));
    const context = { ...ctx, cwd };
    await Promise.all(results.map(event => events.tool_result(event, context)));
    const event = { turnIndex: index++, outcome: 'completed', entries: [], toolResults: results };
    return events.turn_end(event, context);
  }
  return { events, commands, statuses, notices, ctx, begin, stop, step };
}

test('Pi: final settlement only, no extra work for linear tasks, one continuation with reason for each nonlinear trace', async t => {
  const root = await project(t);
  const h = piHost(root);
  for (const steps of [[], linear.slice(0, 2), linear, [...repeated(8), command(true)]]) {
    await h.begin();
    assert.match(h.statuses.at(-1), /cap standby/);
    for (const tool of steps) assert.equal(await h.step([tool]), undefined);
    assert.equal(h.stop(), undefined);
    assert.match(h.statuses.at(-1), /cap skipped \((linear|last-batch-failed)\)/);
    h.events.agent_settled();
  }
  for (const [reason, steps] of Object.entries({ ...traces, 'deep-effort': repeated(8) })) {
    if (reason === 'cross-turn-revisit') {
      await h.begin();
      await h.step([write('private-revisit')]);
      assert.equal(h.stop(), undefined);
      h.events.agent_settled();
    }
    await h.begin();
    for (const tool of steps) assert.equal(await h.step([tool]), undefined);
    assert.equal(h.stop({ outcome: 'error' }), undefined);
    assert.equal(h.stop({ continue: true }), undefined);
    assert.equal(h.stop({ context: { pendingMessages: [{}] } }), undefined);
    const other = { type: 'custom', customType: 'another-extension', data: {} };
    assert.deepEqual(h.stop({ entries: [other] }), { continue: true, entries: [other,
      { type: 'custom_message', customType: 'reactrell.capture', display: true, content: CAPTURE_NOTE }] });
    assert.match(h.statuses.at(-1), new RegExp(`cap triggered \\(${reason}\\)`));
    assert.equal(h.stop(), undefined);
    await h.commands.reactrell.handler('explain', h.ctx);
    assert.match(h.notices.at(-1), new RegExp(reason));
    assert.doesNotMatch(h.notices.at(-1), /private/);
    if (reason === 'deep-effort') {
      const receipt = await cli(root, run, 'new', 'pending', '--summary', 'Draft');
      await h.step([{ tool: 'command', response: JSON.stringify(receipt) }]);
      assert.match(h.statuses.at(-1), /0c·1d cap saved/);
      assert.equal(h.stop(), undefined);
    }
    h.events.agent_settled();
  }
});

test('Pi: an opened guide augments only the final review, including after low-level indexes restart', async t => {
  const root = await project(t);
  const h = piHost(root);
  const saved = await cliInput(root, run, 'Guide.', 'keep', 'known', '--summary', 'Known method');
  await h.begin();
  assert.equal(await h.step([read(join(root, saved.path, 'README.md'))]), undefined);
  for (let i = 0; i < 2; i++) {
    const result = { toolName: 'write', toolCallId: `call-${i}`, input: { path: 'private-a' } };
    await h.events.tool_result(result, h.ctx);
    const event = { turnIndex: 0, messageEntryId: `entry-${i}`, outcome: 'completed', entries: [], toolResults: [result] };
    assert.equal(h.events.turn_end(event, h.ctx), undefined);
    assert.equal(h.events.turn_end(event, h.ctx), undefined);
  }
  const review = h.stop();
  assert.equal(review.continue, true);
  assert.match(review.entries[0].content, /--limits or --contradicts/);
  assert.match(h.statuses.at(-1), /triggered \(backtrack\)/);
});

test('Pi: a valid receipt before settlement overrides nonlinear work', async t => {
  const root = await project(t);
  const h = piHost(root);
  await h.begin();
  await h.step([write('private-a')]);
  await h.step([write('private-a')]);
  const receipt = await cli(root, run, 'new', 'pending', '--summary', 'Draft');
  assert.equal(await h.step([{ tool: 'command', response: JSON.stringify(receipt) }]), undefined);
  assert.equal(h.stop(), undefined);
  assert.match(h.statuses.at(-1), /cap saved/);
});

test('Pi: parallel writes in one batch do not backtrack; retry of next boundary stays idempotent', async t => {
  const root = await project(t);
  const h = piHost(root);
  await h.begin();
  for (const [i, tool] of [[0, 'write'], [1, 'read']]) {
    const results = repeated(24, (_, n) => ({ toolName: tool, toolCallId: `${i}:${n}`, input: { path: 'private-file' } }));
    await Promise.all([...results, results[0]].map(event => h.events.tool_result(event, h.ctx)));
    const boundary = { outcome: 'completed', turnIndex: i, entries: [], toolResults: results };
    assert.equal(h.events.turn_end(boundary, h.ctx), undefined);
    assert.equal(h.events.turn_end(boundary, h.ctx), undefined);
  }
  assert.equal(h.stop(), undefined);
  assert.match(h.statuses.at(-1), /skipped \(linear\)/);
});

test('Pi clears the previous turn footprint on start, shutdown, cwd and resolved-root changes', async t => {
  const rootA = await project(t), rootB = await project(t);
  const h = piHost(rootA);
  async function edit(cwd) {
    await h.begin(cwd);
    await h.step([write('private-file')], cwd);
    const result = h.stop({}, cwd);
    h.events.agent_settled();
    return result;
  }
  assert.equal(await edit(rootA), undefined);
  assert.equal((await edit(rootA)).continue, true);
  await h.events.session_start({}, h.ctx);
  assert.equal(await edit(rootA), undefined);
  h.events.session_shutdown({}, h.ctx);
  assert.equal(await edit(rootA), undefined);
  assert.equal(await edit(rootB), undefined);
  assert.equal(await edit(rootA), undefined);
  const alias = join(rootB, 'alias');
  await symlink(rootA, alias);
  assert.equal(await edit(alias), undefined); // same root, different cwd
  assert.equal((await edit(alias)).continue, true);
  await unlink(alias);
  await symlink(rootB, alias);
  assert.equal(await edit(alias), undefined); // same cwd, different root
});
