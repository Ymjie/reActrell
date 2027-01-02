/** Minimal per-request state for command hooks. Stores no prompt, path, command or code text. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { initialState } from './request.mjs';

const STATE = '.actrell/hook-state';
const TTL = 24 * 60 * 60 * 1000;
const LOCK_WAIT = 100;
const LOCK_STALE = 60 * 1000;
const MAX_KEYS = 64;

const digest = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 24);

function keyOf(host, session, agent, request) {
  return digest([host, session ?? '', agent ?? '', request ?? ''].join('\0'));
}

function locate(root, { host, session, agent, request }, create) {
  const valid = id => typeof id === 'string' && id.length > 0 && id.length <= 2048;
  if (!valid(session) || (!valid(request) && request !== '') || (agent !== undefined && !valid(agent))) return undefined;
  const dir = join(root, STATE);
  for (const path of [join(root, '.actrell'), dir]) {
    if (create) {
      try { mkdirSync(path); } catch (e) { if (e.code !== 'EEXIST') return undefined; }
    }
    try { if (!lstatSync(path).isDirectory()) return undefined; }
    catch { return undefined; }
  }
  return { dir, key: keyOf(host, session, agent, request) };
}

// A session-scoped lock file. Wait up to 100 ms; reclaim a lock older than 60 s.
function lock(dir, name) {
  const path = join(dir, `${name}.lock`);
  const deadline = Date.now() + LOCK_WAIT;
  while (true) {
    try {
      const fd = openSync(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
      try { writeSync(fd, String(process.pid)); } finally { closeSync(fd); }
      return () => { try { unlinkSync(path); } catch { /* already gone */ } };
    } catch (e) {
      if (e.code !== 'EEXIST') return undefined;
      try {
        if (Date.now() - statSync(path).mtimeMs > LOCK_STALE) { unlinkSync(path); continue; }
      } catch { /* raced; retry */ }
      if (Date.now() >= deadline) return undefined;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

function read(dir, key) {
  try {
    const data = JSON.parse(readFileSync(join(dir, `${key}.json`), 'utf8'));
    if (!data || data.schema !== 2 || data.expires < Date.now()) return undefined;
    return data;
  } catch { return undefined; }
}

function write(dir, key, data) {
  const tmp = join(dir, `.${key}.${process.pid}.tmp`);
  const fd = openSync(tmp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
  try { writeSync(fd, JSON.stringify(data)); } finally { closeSync(fd); }
  try { renameSync(tmp, join(dir, `${key}.json`)); }
  finally { try { unlinkSync(tmp); } catch { /* renamed away */ } }
}

// Limit metadata reads on the prompt path; tool events never sweep.
function sweep(dir) {
  let names;
  try { names = readdirSync(dir); } catch { return; }
  const now = Date.now();
  // Sample across the directory rather than revisiting the same fresh keys.
  for (let i = 0, start = Math.floor(Math.random() * names.length); i < Math.min(MAX_KEYS, names.length); i++) {
    const name = names[(start + i) % names.length];
    if (!name.endsWith('.json') && !name.endsWith('.lock')) continue;
    try {
      const path = join(dir, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) continue;
      const stale = name.endsWith('.lock') ? now - info.mtimeMs > LOCK_STALE
        : (() => { try { return JSON.parse(readFileSync(path, 'utf8')).expires < now; } catch { return true; } })();
      if (stale) rmSync(path);
    } catch { /* skip what we cannot judge */ }
  }
}

export function blank(host, session, request) {
  return {
    schema: 2, host, session: session ? digest(session) : '', request: request ? digest(request) : '',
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

/** Session counters use the same atomic state files and expiry as requests. */
export function readCaptureSession(root, host, session, agent) {
  if (typeof session !== 'string' || !session || session.length > 2048) return undefined;
  const location = locate(root, { host, session, agent, request: '' }, false);
  const state = location && read(location.dir, location.key);
  if (!state || typeof state.workUnits !== 'number') return undefined;
  return { workUnits: Math.min(Math.max(state.workUnits, 0), 1_000_000), activated: state.activated === true, saved: state.saved === true };
}

export function updateCaptureSession(root, host, session, agent, mutate) {
  if (typeof session !== 'string' || !session || session.length > 2048) return undefined;
  return updateState(root, { host, session, agent, request: '' }, state => {
    const next = mutate({ workUnits: state?.workUnits ?? 0, activated: state?.activated === true });
    return next === false ? undefined : { ...state, ...next };
  });
}

/**
 * Load, mutate and save the state for one request. `mutate` receives the current
 * record (or a blank one) and returns the next record, or undefined to skip saving.
 * Returns the saved record, or undefined when the update was skipped.
 */
export function updateState(root, identity, mutate, { clean = false, create = true } = {}) {
  const location = locate(root, identity, create);
  if (!location) return undefined;
  const { dir, key } = location;
  const { host, session, request } = identity;
  const release = lock(dir, key);
  if (!release) return undefined;
  try {
    const current = { ...blank(host, session, request), ...read(dir, key) };
    if (request && current.request && current.request !== digest(request)) return undefined;
    const next = mutate(current);
    if (!next) return undefined;
    next.expires = Date.now() + TTL;
    write(dir, key, next);
    if (clean) sweep(dir);
    return next;
  } catch {
    return undefined;
  } finally {
    release();
  }
}
