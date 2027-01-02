/** Minimal per-request state for command hooks. Stores no prompt, path, command or code text. */
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { initialState } from './request.mjs';

const STATE = '.actrell/hook-state';
const TTL = 24 * 60 * 60 * 1000;
const SCHEMA = 3;
const LOCK_WAIT = 8_000; // Leave headroom for the host's 10 s hook deadline.
const LEGACY_LOCK_STALE = 60_000;
const MAX_KEYS = 64;

const digest = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 24);

function keyOf(host, session, agent, request) {
  return digest([host, session ?? '', agent ?? '', request ?? ''].join('\0'));
}

function stateDirectory(root, create = false) {
  const dir = join(root, STATE);
  for (const path of [join(root, '.actrell'), dir]) {
    if (create) {
      try { mkdirSync(path); } catch (e) { if (e.code !== 'EEXIST') return undefined; }
    }
    try { if (!lstatSync(path).isDirectory()) return undefined; }
    catch { return undefined; }
  }
  return dir;
}

function locate(root, { host, session, agent, request }, create) {
  const valid = id => typeof id === 'string' && id.length > 0 && id.length <= 2048;
  if (!valid(session) || (!valid(request) && request !== '') || (agent !== undefined && !valid(agent))) return undefined;
  const dir = stateDirectory(root, create);
  if (dir) return { dir, key: keyOf(host, session, agent, request) };
}

function readRegular(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1) return;
    return readFileSync(fd, 'utf8');
  } finally { closeSync(fd); }
}

function ownerGone(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return false;
  try { process.kill(pid, 0); } catch (e) { return e.code === 'ESRCH'; }
  return false;
}

function releaseOwner(path, owner) {
  try { unlinkSync(join(path, owner)); } catch { return; }
  try { rmdirSync(path); } catch { /* already gone, or another owner moved in */ }
}

function reclaim(path) {
  try {
    const info = lstatSync(path);
    if (info.isDirectory()) {
      const owners = readdirSync(path);
      const owner = owners.length === 1 && /^(\d+)-[a-f0-9-]+$/.exec(owners[0]);
      if (!owners.length) {
        try { rmdirSync(path); } catch { /* another owner may have acquired it */ }
      } else if (owner && ownerGone(Number(owner[1]))) releaseOwner(path, owners[0]);
    } else if (info.isFile() && Date.now() - info.mtimeMs > LEGACY_LOCK_STALE) {
      // Older installs used a regular PID file. unlink cannot remove a new lock directory.
      const text = readRegular(path);
      if (text === '' || ownerGone(Number(text))) unlinkSync(path);
    } else if (!info.isFile()) return false;
  } catch (e) { if (e.code !== 'ENOENT') return false; }
  return true;
}

// Rename publishes a nonempty directory atomically. POSIX refuses to replace a
// nonempty destination. Release/recovery removes only the unique owner marker;
// a retrying process can never unlink a different owner's lock.
async function lock(dir, key, wait = LOCK_WAIT) {
  const path = join(dir, `${key}.lock`);
  const owner = `${process.pid}-${randomUUID()}`;
  const pending = join(dir, `.${key}.${owner}.tmp`);
  const deadline = performance.now() + wait;
  try {
    mkdirSync(pending, { mode: 0o700 });
    writeFileSync(join(pending, owner), '', { flag: 'wx', mode: 0o600 });
    let pause = 2;
    while (true) {
      try {
        renameSync(pending, path);
        return () => releaseOwner(path, owner);
      } catch (e) {
        if (!['ENOTEMPTY', 'EEXIST', 'ENOTDIR', 'EISDIR'].includes(e.code)) return;
      }
      if (performance.now() >= deadline || !reclaim(path)) return;
      // Back off with jitter to avoid waking all waiting hooks at once.
      await delay(pause + Math.random() * pause);
      pause = Math.min(32, pause * 2);
    }
  } catch { return undefined; }
  finally { releaseOwner(pending, owner); }
}

function read(dir, key) {
  try {
    const data = JSON.parse(readRegular(join(dir, `${key}.json`)));
    if (data?.schema === SCHEMA && Number.isFinite(data.expires) && data.expires > Date.now()) return data;
  } catch { /* missing or unreadable */ }
}

function stateWritable(path) {
  try {
    const info = lstatSync(path);
    return info.isFile() && info.nlink === 1;
  } catch (e) { return e.code === 'ENOENT'; }
}

function write(path, dir, key, data) {
  const tmp = join(dir, `.${key}.${randomUUID()}.tmp`);
  const fd = openSync(tmp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  try {
    try { writeFileSync(fd, JSON.stringify(data)); } finally { closeSync(fd); }
    renameSync(tmp, path);
  } finally { try { unlinkSync(tmp); } catch { /* renamed away */ } }
}

// Only prompts sweep, after releasing their locks. Recheck expiry with the
// same lock as the writer so a sweep cannot unlink a freshly replaced record.
export async function sweepHookState(root) {
  const dir = stateDirectory(root);
  if (!dir) return;
  let names;
  try { names = readdirSync(dir); } catch { return; }
  for (let i = 0, start = Math.floor(Math.random() * names.length); i < Math.min(MAX_KEYS, names.length); i++) {
    const name = names[(start + i) % names.length];
    if (/^[a-f0-9]{24}\.lock$/.test(name)) { reclaim(join(dir, name)); continue; }
    if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
    const key = name.slice(0, -5);
    if (read(dir, key)) continue;
    const release = await lock(dir, key, 0);
    if (!release) continue;
    try {
      const path = join(dir, name);
      if (!read(dir, key) && lstatSync(path).isFile()) unlinkSync(path);
    } catch { /* already gone or unreadable */ }
    finally { release(); }
  }
}

export function blank(host, session, request) {
  return {
    schema: SCHEMA, host, session: session ? digest(session) : '', request: request ? digest(request) : '',
    expires: Date.now() + TTL, allowed: [], ...initialState(),
  };
}

// Atomic snapshots are enough for this I/O shortcut: the allowed set is fixed
// at prompt start. The tool decision still restores and checks state under lock.
export function hasRecallCandidates(root, identity) {
  const location = locate(root, identity, false);
  const state = location && read(location.dir, location.key);
  if (state?.started && state.request === digest(identity.request)) return state.allowed.length > 0;
}

/** Serialize a Stop decision and the previous-turn footprint in the same session. */
export function updateCaptureSession(root, identity, mutate) {
  return updateState(root, { ...identity, request: '' }, async state => {
    const session = { lastTurnEditedFiles: Array.isArray(state.lastTurnEditedFiles)
      ? state.lastTurnEditedFiles.filter(key => typeof key === 'string' && /^[a-f0-9]{16}$/.test(key)).slice(-32) : [] };
    if (await mutate(session)) return { schema: SCHEMA, host: state.host, session: state.session, request: '', ...session };
  });
}

/**
 * Load, mutate and save the state for one request. `mutate` receives the current
 * record (or a blank one) and returns the next record, or undefined to skip saving.
 * Returns the saved record, or undefined when the update was skipped.
 */
export async function updateState(root, identity, mutate, { create = true } = {}) {
  const location = locate(root, identity, create);
  if (!location) return undefined;
  const { dir, key } = location;
  const { host, session, request } = identity;
  const release = await lock(dir, key);
  if (!release) return undefined;
  try {
    const path = join(dir, `${key}.json`);
    if (!stateWritable(path)) return undefined;
    const current = { ...blank(host, session, request), ...read(dir, key) };
    if (request && current.request && current.request !== digest(request)) return undefined;
    const next = await mutate(current);
    if (!next) return undefined;
    next.expires = Date.now() + TTL;
    write(path, dir, key, next);
    return next;
  } catch {
    return undefined;
  } finally {
    release();
  }
}
