/** Minimal per-request state for command hooks. Stores no prompt, path, command or code text. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { directory } from './files.mjs';

const STATE = '.actrell/hook-state';
const TTL = 24 * 60 * 60 * 1000;
const LOCK_WAIT = 100;
const LOCK_STALE = 60 * 1000;
const MAX_KEYS = 64;

const digest = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 24);

function keyOf(host, session, agent, request) {
  return digest([host, session ?? '', agent ?? '', request ?? ''].join('\0'));
}

function dirOf(root) {
  const dir = join(root, STATE);
  try {
    if (!lstatSync(dir).isDirectory()) return undefined;
  } catch (e) {
    if (e.code !== 'ENOENT') return undefined;
    try { mkdirSync(dir, { recursive: false }); } catch (inner) { if (inner.code !== 'EEXIST') return undefined; }
    try { if (!lstatSync(dir).isDirectory()) return undefined; } catch { return undefined; }
  }
  return dir;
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
    if (!data || typeof data !== 'object' || data.expires < Date.now()) return undefined;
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

// Drop expired files, bounded so a prompt event never does unbounded work.
function sweep(dir) {
  let names;
  try { names = readdirSync(dir); } catch { return; }
  const now = Date.now();
  let removed = 0;
  for (const name of names) {
    if (removed >= MAX_KEYS) return;
    if (!name.endsWith('.json') && !name.endsWith('.lock')) continue;
    try {
      const path = join(dir, name);
      const info = lstatSync(path);
      if (info.isSymbolicLink()) continue;
      const stale = name.endsWith('.lock') ? now - info.mtimeMs > LOCK_STALE
        : (() => { try { return JSON.parse(readFileSync(path, 'utf8')).expires < now; } catch { return true; } })();
      if (stale) { rmSync(path); removed++; }
    } catch { /* skip what we cannot judge */ }
  }
}

export function blank(host, session, request) {
  return {
    host, session: session ? digest(session) : '', request: request ? digest(request) : '',
    expires: Date.now() + TTL, allowed: [], hinted: [], files: {}, failures: 0,
    recovered: false, nudged: false,
  };
}

/**
 * Load, mutate and save the state for one request. `mutate` receives the current
 * record (or a blank one) and returns the next record, or undefined to skip saving.
 * Returns the saved record, or undefined when the update was skipped.
 */
export function updateState(root, { host, session, agent, request }, mutate) {
  const dir = dirOf(root);
  if (!dir) return undefined;
  const key = keyOf(host, session, agent, request);
  const release = lock(dir, key);
  if (!release) return undefined;
  try {
    const current = read(dir, key) ?? blank(host, session, request);
    if (request && current.request && current.request !== digest(request)) return undefined;
    const next = mutate(current);
    if (!next) return current;
    next.expires = Date.now() + TTL;
    write(dir, key, next);
    if (request) sweep(dir);
    return next;
  } catch {
    return undefined;
  } finally {
    release();
  }
}

/** True when the state directory is a real directory we can use. */
export async function stateReady(root) {
  try { return !!(await directory(root, '.actrell') ?? true) && !!dirOf(root); }
  catch { return false; }
}
