import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { exec, project, repo, cliInput } from './util.mjs';
import { CAPTURE_NOTE } from '../skills/reactrell/lib/hint.mjs';

const installer = join(repo, 'install.mjs');
const hookEntry = root => join(root, '.agents/skills/reactrell/hosts/hook.mjs');
const runnerEntry = root => join(root, '.agents/skills/reactrell/run.mjs');
const withUsage = { env: { ...process.env, REACTRELL_USAGE: '1' } };

async function install(t, ...flags) {
  const root = await project(t);
  const { stdout } = await exec(process.execPath, [installer, root, ...flags], { cwd: repo, timeout: 30000 });
  return { root, result: JSON.parse(stdout) };
}

async function hook(root, host, payload, { cwd = root, env = {} } = {}) {
  const { stdout } = await exec(process.execPath, [hookEntry(root), host], {
    cwd, env: { ...env }, timeout: 15000,
  }).catch(error => ({ stdout: error.stdout ?? '' }));
  return stdout.trim();
}

async function feed(root, host, input, { cwd, env, batch = true } = {}) {
  let event;
  try { event = JSON.parse(input); } catch { /* test malformed JSON as-is */ }
  if (host === 'claude' && event?.turn_id) {
    event.prompt_id = event.turn_id;
    delete event.turn_id;
    input = JSON.stringify(event);
  }
  const result = await callHook(root, host, input, { cwd, env });
  if (host !== 'claude' || !batch || event?.hook_event_name !== 'PostToolUse') return result;
  assert.equal(result, '');
  return callHook(root, host, JSON.stringify({ ...event, hook_event_name: 'PostToolBatch', tool_calls: [event] }), { cwd, env });
}

async function callHook(root, host, input, { cwd, env } = {}) {
  const call = exec(process.execPath, [hookEntry(root), host], { cwd: cwd ?? root, timeout: 15000, env: env ? { ...env } : undefined });
  call.child.stdin.on('error', () => {});
  call.child.stdin.end(input);
  const { stdout } = await call;
  return stdout.trim();
}

const parse = out => JSON.parse(out).hookSpecificOutput?.additionalContext;
const keep = (root, name, extra, text = 'Guide with an explicit precondition.') => feedStdin(runnerEntry(root), text, 'keep', name, ...extra);

function feedStdin(entry, input, ...args) {
  return exec(process.execPath, [entry, ...args], { cwd: process.cwd(), timeout: 15000 }).then(async ({ stdout }) => {
    return JSON.parse(stdout);
  }).catch(async error => {
    throw error;
  });
}

test('installer writes Codex hooks.json and Claude settings.json without touching unrelated keys', async t => {
  const { root } = await install(t, '--codex', '--claude');
  const codex = JSON.parse(await readFile(join(root, '.codex/hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(codex.hooks).sort(), ['PostToolUse', 'UserPromptSubmit']);
  assert.equal(codex.hooks.UserPromptSubmit.length, 1);
  assert.ok(codex.hooks.UserPromptSubmit[0].hooks[0].command.startsWith(`node ${JSON.stringify(hookEntry(root))} codex`));
  const claude = JSON.parse(await readFile(join(root, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(Object.keys(claude.hooks).sort(), ['PostToolBatch', 'PostToolUse', 'PostToolUseFailure', 'UserPromptSubmit']);
  assert.ok(claude.hooks.PostToolUse[0].hooks[0].command.endsWith(' claude'));
  assert.equal(await readFile(join(root, '.claude/skills/reactrell/SKILL.md'), 'utf8'),
    await readFile(join(root, '.agents/skills/reactrell/SKILL.md'), 'utf8'));
});

test('reinstalls leave config unchanged; existing hooks and unknown keys are preserved', async t => {
  const { root } = await install(t, '--codex');
  const path = join(root, '.codex/hooks.json');
  const existing = JSON.parse(await readFile(path, 'utf8'));
  existing.hooks.SessionStart = [{ matcher: '', hooks: [{ type: 'command', command: 'echo hi' }] }];
  existing.description = 'kept';
  await writeFile(path, JSON.stringify(existing));
  await exec(process.execPath, [installer, root, '--codex'], { cwd: repo, timeout: 30000 });
  const after = JSON.parse(await readFile(path, 'utf8'));
  assert.deepEqual(after.hooks.SessionStart, existing.hooks.SessionStart);
  assert.equal(after.description, 'kept');
  assert.equal(after.hooks.UserPromptSubmit.length, 1);
});

test('installers refuse invalid config and divergent copies, and keep foreign hooks', async t => {
  const root = await project(t);
  await mkdir(join(root, '.codex'), { recursive: true });
  await writeFile(join(root, '.codex/hooks.json'), 'not json');
  await assert.rejects(exec(process.execPath, [installer, root, '--codex'], { cwd: repo, timeout: 30000 }), /Refusing unparseable/);
  const foreign = { matcher: '', hooks: [{ type: 'command', command: 'node /somewhere/else hook.mjs codex' }] };
  await writeFile(join(root, '.codex/hooks.json'), JSON.stringify({ hooks: { UserPromptSubmit: [foreign] } }));
  await exec(process.execPath, [installer, root, '--codex'], { cwd: repo, timeout: 30000 });
  const merged = JSON.parse(await readFile(join(root, '.codex/hooks.json'), 'utf8'));
  assert.equal(merged.hooks.UserPromptSubmit.length, 2);
  assert.deepEqual(merged.hooks.UserPromptSubmit[0], foreign);
  await rm(join(root, '.agents/skills/reactrell/SKILL.md'));
  await writeFile(join(root, '.agents/skills/reactrell/SKILL.md'), 'local edit');
  await assert.rejects(exec(process.execPath, [installer, root, '--codex'], { cwd: repo, timeout: 30000 }), /Won't overwrite/);
});

test('hook entry stays silent on unknown hosts, malformed JSON, and foreign working directories', async t => {
  const { root } = await install(t, '--claude');
  assert.equal(await feed(root, 'claude', 'not json'), '');
  assert.equal(await feed(root, 'unknown', '{}'), '');
  assert.equal(await feed(root, 'claude', '{"hook_event_name":"SessionStart"}'), '');
  const outside = await project(t);
  assert.equal(await feed(root, 'claude', '{"hook_event_name":"UserPromptSubmit","prompt":"x"}', { cwd: outside }), '');
});

test('prompt and tool events surface methods through each host without executing anything', async t => {
  const { root } = await install(t, '--codex', '--claude');
  const marker = join(root, 'executed');
  await cliInput(root, runnerEntry(root), 'Compare two request histories.', 'keep', 'history-check', '--summary', 'Compare request independence',
    '--on', '缓存串值', '--signal', 'cache.set(', '--path', 'src/**/quote.js');
  await assert.rejects(readFile(marker), { code: 'ENOENT' });
  for (const host of ['codex', 'claude']) {
    const prompt = await feed(root, host, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '请处理缓存串值', session_id: 's1', turn_id: 't1' }), { env: {} });
    assert.match(parse(prompt), /history-check@1/);
    const quiet = await feed(root, host, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '让报价接口快一点', session_id: 's2', turn_id: 't1' }));
    assert.equal(quiet, '');
    const codexTool = { hook_event_name: 'PostToolUse', tool_name: 'apply_patch', tool_input: { path: 'src/quote.js', new_text: 'cache.set(key, value)' }, session_id: 's2', turn_id: 't1' };
    const claudeTool = { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: 'src/quote.js', content: 'cache.set(key, value)' }, session_id: 's2', turn_id: 't1' };
    const tool = await feed(root, host, JSON.stringify(host === 'codex' ? codexTool : claudeTool), { env: {} });
    assert.match(parse(tool), /history-check@1/);
    assert.doesNotMatch(parse(tool), /secretValue|key, value/);
    assert.equal((parse(tool).match(/history-check@1/g) ?? []).length, 1);
  }
  await assert.rejects(readFile(join(root, '.actrell/usage.jsonl')), { code: 'ENOENT' });
});

test('Codex 0.172.0 wire samples replay multi-file patches and do not guess Bash exit status', async t => {
  const { root } = await install(t, '--codex');
  const save = (name, flag, cue) => cliInput(root, runnerEntry(root), 'Guide.', 'keep', name, '--summary', name, flag, cue);
  await save('updated-file', '--path', 'nested/before.txt');
  await save('added-file', '--path', 'nested/second file.txt');
  await save('added-signal', '--signal', 'updated');
  await save('removed-signal', '--signal', 'old');
  await save('bash-failure', '--error', 'smoke-bad-stderr');
  await save('failed-patch', '--path', 'nested/absent.txt');
  const wire = await readFile(new URL('./fixtures/codex-0.172.0-hook.jsonl', import.meta.url), 'utf8');
  const [prompt, ok, nonzero, patch, attempt] = wire.trim().split('\n').map(line => JSON.parse(line));
  const cwd = join(root, 'nested');
  await mkdir(cwd);
  const send = (event, fields) => feed(root, 'codex', JSON.stringify({ ...event, cwd, ...fields }));
  assert.equal(await send(prompt), '');
  assert.equal(await send(ok), '');
  assert.equal(await send(nonzero), ''); // The real hook omitted any failure metadata.
  assert.equal(await send(attempt), ''); // The failed patch emitted only a PreToolUse event.
  assert.equal(await send(attempt, { hook_event_name: 'PostToolUse', tool_use_id: 'patch-error',
    tool_response: 'Exit code: 1\nWall time: 0.1 seconds\nOutput:\nPatch failed.' }), '');
  const output = JSON.parse(await send(patch)).hookSpecificOutput;
  assert.equal(output.hookEventName, 'PostToolUse');
  for (const ref of ['updated-file', 'added-file', 'added-signal']) assert.match(output.additionalContext, new RegExp(`${ref}@1`));
  assert.doesNotMatch(output.additionalContext, /removed-signal@1|failed-patch@1|smoke-bad-stderr/);
  assert.equal(await send(patch), ''); // A replay does not advance the capture counter.
  assert.equal(await send(prompt, { session_id: 'explicit' }), '');
  assert.match(parse(await send(nonzero, { session_id: 'explicit', is_error: true })), /bash-failure@1/);
  await assert.rejects(readFile(join(cwd, 'second file.txt')), { code: 'ENOENT' });
});

test('failed shell output triggers error signatures only when failure is explicit', async t => {
  const { root } = await install(t, '--codex', '--claude');
  await cliInput(root, runnerEntry(root), 'Check quota failures.', 'keep', 'failure-check', '--summary', 'Review quota failures', '--error', 'RangeError: quota too small');
  for (const host of ['codex', 'claude']) {
    await feed(root, host, JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '让报价接口快一点', session_id: 's3', turn_id: 't1' }));
    const codexFail = { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { success: false, output: 'RangeError: quota too small (private logs)' }, session_id: 's3', turn_id: 't1' };
    const claudeFail = { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_response: { is_error: true, stderr: 'RangeError: quota too small (private logs)' }, session_id: 's3', turn_id: 't1' };
    const failed = await feed(root, host, JSON.stringify(host === 'codex' ? codexFail : claudeFail));
    assert.match(parse(failed), /failure-check@1/);
    const codexOk = { ...codexFail, tool_response: { output: 'RangeError: quota too small' } };
    const claudeOk = { ...claudeFail, tool_response: { output: 'RangeError: quota too small' } };
    assert.equal(await feed(root, host, JSON.stringify(host === 'codex' ? codexOk : claudeOk)), '');
    const stateEvent = { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', error: 'RangeError: quota too small', session_id: 's3', turn_id: 't1' };
    assert.equal(await feed(root, host, JSON.stringify(stateEvent)), '');
    const last = await feed(root, host, JSON.stringify(host === 'codex' ? codexFail : claudeFail));
    assert.equal(last ? parse(last) : undefined, host === 'claude' ? CAPTURE_NOTE : undefined);
  }
});

test('state keys are isolated per host/session/request and never store plaintext', async t => {
  const { root } = await install(t, '--codex', '--claude');
  await cliInput(root, runnerEntry(root), 'Compare histories.', 'keep', 'history-check', '--summary', 'Compare request independence', '--on', '缓存串值', '--signal', 'cache.set(', '--path', 'src/**/quote.js');
  await feed(root, 'claude', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '缓存串值', session_id: 'claude-session', turn_id: 'turn-a' }));
  await feed(root, 'codex', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '缓存串值', session_id: 'codex-session', turn_id: 'turn-a' }));
  const dir = join(root, '.actrell/hook-state');
  const names = await readdir(dir);
  assert.equal(names.filter(name => name.endsWith('.json')).length, 4); // request + session state per host
  for (const name of names) {
    const body = await readFile(join(dir, name), 'utf8');
    assert.doesNotMatch(body, /缓存串值|claude-session|codex-session|turn-a/);
  }
});

test('guide reads are recorded through hook events too', async t => {
  const { root } = await install(t, '--claude');
  const kept = await cliInput(root, runnerEntry(root), 'Guide.', 'keep', 'history-check', '--summary', 'Compare request independence', '--on', '缓存串值');
  await feed(root, 'claude', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: '缓存串值', session_id: 's', turn_id: 't' }), withUsage);
  await feed(root, 'claude', JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: `.actrell/history/history-check/1/files/README.md` }, session_id: 's', turn_id: 't' }), withUsage);
  const usage = JSON.parse((await exec(process.execPath, [runnerEntry(root), 'usage'], { cwd: root, timeout: 15000 })).stdout);
  const ref = usage.refs.find(r => r.ref === kept.ref);
  assert.equal(ref.hints, 1);
  assert.equal(ref.reads, 1);
  assert.equal(ref.readsAfterHint, 1);
});

test('command hooks fill idle budget from tool-only evidence and attribute manual guide reads', async t => {
  const { root } = await install(t, '--codex', '--claude');
  const save = (name, ...flags) => cliInput(root, runnerEntry(root), 'Guide.', 'keep', name, '--summary', name, ...flags);
  for (const name of ['a', 'b', 'c']) await save(name, '--on', 'quote service');
  await save('rethink', '--when', 'same-failure-after-edit');
  await save('scope', '--path', 'src/**');
  for (const host of ['codex', 'claude']) {
    let turn = 't';
    const send = payload => feed(root, host, JSON.stringify({ session_id: 's', turn_id: turn, ...payload }), withUsage);
    const tool = (name, path, response) => send({ hook_event_name: 'PostToolUse', tool_name: name,
      tool_input: name === 'apply_patch' ? { command: `*** Begin Patch\n*** Add File: ${path}\n+content\n*** End Patch` }
        : { path, file_path: path, command: 'npm test' }, tool_response: response });
    const initial = parse(await send({ hook_event_name: 'UserPromptSubmit', prompt: 'quote service' }));
    assert.doesNotMatch(initial, /c@1/);
    const fail = () => tool('Bash', undefined, { is_error: true, output: 'private error' });
    assert.equal(await fail(), '');
    assert.match(parse(await tool(host === 'codex' ? 'apply_patch' : 'Write', 'src/private.js')), /scope@1/);
    const last = await fail(); // the three-version hard cap does not grow
    assert.equal(last ? parse(last) : undefined, host === 'claude' ? CAPTURE_NOTE : undefined);
    turn = 'second';
    await send({ hook_event_name: 'UserPromptSubmit', prompt: 'review' });
    const read = host === 'codex' ? 'read_file' : 'Read';
    await tool(read, '.actrell/history/scope/1/files/README.md');
    assert.equal(await tool(read, 'src/private.js'), '');
  }
  const usage = JSON.parse((await exec(process.execPath, [runnerEntry(root), 'usage'], { cwd: root })).stdout);
  assert.equal(usage.refs.find(r => r.ref === 'scope@1').readsWithoutHint, 2);
  assert.doesNotMatch(await readFile(join(root, '.actrell/usage.jsonl'), 'utf8'), /private|quote service/);
});
