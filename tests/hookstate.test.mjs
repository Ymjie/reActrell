import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, readdir, readlink, rename, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sweepHookState, updateState } from '../skills/reactrell/lib/hookstate.mjs';
import { exec, project } from './util.mjs';

const identity = { host: 'codex', session: 'session', request: 'request' };
const increment = state => ({ ...state, workUnits: state.workUnits + 1 });
const dirAt = root => join(root, '.actrell', 'hook-state');
const moduleURL = new URL('../skills/reactrell/lib/hookstate.mjs', import.meta.url).href;

function worker(root, code) {
  return exec(process.execPath, ['--input-type=module', '-e', `
    import { updateState } from ${JSON.stringify(moduleURL)};
    const identity = ${JSON.stringify(identity)};
    const increment = ${increment};
    ${code}
  `], { cwd: root, timeout: 10_000 });
}

test('concurrent updaters recover an abandoned owner and never steal a live lock', async t => {
  const root = await project(t);
  const dir = dirAt(root);
  await updateState(root, identity, increment);
  const holder = worker(root, `await updateState(process.cwd(), identity, () => {
    process.stdout.write('locked');
    const wait = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(wait, 0, 0, 10_000);
  });`);
  // Attach the rejection handler before deliberately killing the child.
  const finished = holder.catch(error => error);
  let writers = [];
  try {
    const ready = once(holder.child.stdout, 'data');
    assert.equal(await Promise.race([ready.then(([chunk]) => String(chunk)), finished]), 'locked');
    const lock = (await readdir(dir)).find(name => name.endsWith('.lock'));
    const original = await readdir(join(dir, lock));
    const old = new Date(Date.now() - 120_000);
    await utimes(join(dir, lock), old, old);
    await sweepHookState(root);
    assert.deepEqual(await readdir(join(dir, lock)), original);
    writers = Array.from({ length: 16 }, () => worker(root, `
      const state = await updateState(process.cwd(), identity, increment);
      if (!state) process.exitCode = 1;
    `));
    assert.equal(holder.child.kill('SIGKILL'), true);
    assert.equal((await finished).signal, 'SIGKILL');
    await Promise.all(writers);
    const names = await readdir(dir);
    assert.equal(names.length, 1);
    const state = JSON.parse(await readFile(join(dir, names[0]), 'utf8'));
    assert.equal(state.workUnits, 17);
  } finally {
    holder.child.kill('SIGKILL');
    await finished;
    await Promise.allSettled(writers);
  }
});

test('hook state still expires after 24h, and sweep skips a snapshot being updated', async t => {
  const root = await project(t);
  const dir = dirAt(root);
  const before = Date.now();
  await updateState(root, identity, increment);
  const [name] = await readdir(dir);
  const path = join(dir, name);
  const state = JSON.parse(await readFile(path, 'utf8'));
  assert.ok(state.expires >= before + 86_400_000 && state.expires <= Date.now() + 86_400_000);
  await writeFile(path, JSON.stringify({ ...state, expires: before - 1 }));
  let unlock, entered;
  const gate = new Promise(resolve => { unlock = resolve; });
  const active = new Promise(resolve => { entered = resolve; });
  const write = updateState(root, identity, async fresh => {
    entered();
    await gate;
    assert.equal(fresh.workUnits, 0);
    return increment(fresh);
  });
  try {
    await Promise.race([active, write]);
    await sweepHookState(root);
    assert.equal(JSON.parse(await readFile(path, 'utf8')).expires, before - 1);
  } finally { unlock(); }
  assert.equal((await write).workUnits, 1);
  await sweepHookState(root);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).workUnits, 1);
  await writeFile(path, JSON.stringify({ ...state, expires: before - 1 }));
  await sweepHookState(root);
  assert.deepEqual(await readdir(dir), []);
});

test('hook state and locks do not follow linked files or directories', async t => {
  const root = await project(t);
  const outside = await project(t);
  const dir = dirAt(root);
  await updateState(root, identity, increment);
  const [name] = await readdir(dir);
  const target = join(outside, 'state');
  const file = join(dir, name);
  await rename(file, target);
  const original = await readFile(target, 'utf8');
  await symlink(target, file);
  let called = false;
  const update = () => updateState(root, identity, state => { called = true; return increment(state); });
  assert.equal(await update(), undefined);
  await sweepHookState(root);
  assert.equal(await readlink(file), target);
  const outsideLock = join(outside, 'lock');
  await mkdir(outsideLock);
  const lock = join(dir, name.replace(/\.json$/, '.lock'));
  await symlink(outsideLock, lock, 'dir');
  assert.equal(await update(), undefined);
  assert.equal(await readlink(lock), outsideLock);
  assert.deepEqual(await readdir(outsideLock), []);
  const foreign = join(outside, 'hook-state');
  await rename(dir, foreign);
  await symlink(foreign, dir, 'dir');
  assert.equal(await update(), undefined);
  await sweepHookState(root);
  assert.equal(called, false);
  assert.equal(await readFile(target, 'utf8'), original);
});
