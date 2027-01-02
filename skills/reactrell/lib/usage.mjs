/** Metadata-only feedback: which hints were shown and whether a method file was later read. */
import { closeSync, constants, lstatSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { bytes, directory, requireThat } from './files.mjs';
import { parseRef } from './match.mjs';

const LOG = '.actrell/usage.jsonl';
const MAX_BYTES = 1024 * 1024;
const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0;

function normalize(event) {
  requireThat(event && typeof event === 'object', 'usage event must be an object');
  const { event: kind, ref, nearby, afterHint } = event;
  requireThat(kind === 'hint' || kind === 'read', 'usage event must be hint or read');
  parseRef(ref, true);
  return { at: new Date().toISOString(), event: kind, ref, ...(kind === 'hint' && nearby === true ? { nearby: true } : {}),
    ...(kind === 'read' && typeof afterHint === 'boolean' ? { afterHint } : {}) };
}

function line(event) {
  const text = JSON.stringify(normalize(event)) + '\n';
  requireThat(Buffer.byteLength(text) <= 512, 'usage event too large');
  return text;
}

export const usageEnabled = () => process.env.REACTRELL_USAGE === '1';

// Synchronous so a host hook can record without awaiting.
export function recordUsageSync(root, event) {
  if (!usageEnabled()) return { recorded: false, reason: 'usage logging is disabled' };
  const text = line(event);
  const dir = join(root, '.actrell');
  try {
    requireThat(lstatSync(dir).isDirectory(), `Expected a regular directory, not a link: ${dir}`);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    try { mkdirSync(dir); } catch (inner) { if (inner.code !== 'EEXIST') throw inner; }
    requireThat(lstatSync(dir).isDirectory(), `Expected a regular directory, not a link: ${dir}`);
  }
  const path = join(dir, 'usage.jsonl');
  let existing;
  try { existing = lstatSync(path); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (existing) {
    requireThat(existing.isFile() && existing.nlink === 1, `Refusing to append to linked or non-regular usage log: ${LOG}`);
    if (existing.size >= MAX_BYTES) return { recorded: false, reason: 'usage log is full' };
  }
  const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | O_NOFOLLOW, 0o644);
  try {
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
  return { recorded: true };
}

/** Summarize local usage metadata. Unreadable lines are counted, never repaired. */
export async function usageSummary(root) {
  const dir = await directory(root, '.actrell');
  if (!dir) return { events: 0, unreadable: 0, refs: [] };
  let data;
  try { data = await bytes(join(root, LOG), MAX_BYTES * 4); }
  catch (e) { if (e.code === 'ENOENT') return { events: 0, unreadable: 0, refs: [] }; throw e; }
  const refs = new Map();
  let events = 0, unreadable = 0;
  for (const raw of data.toString('utf8').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const { event, ref, nearby, afterHint } = JSON.parse(raw);
      if (!['hint', 'read'].includes(event)) { unreadable++; continue; }
      parseRef(ref, true);
      const entry = refs.get(ref) ?? { ref, hints: 0, nearby: 0, reads: 0 };
      if (event === 'hint') {
        entry.hints++;
        if (nearby) entry.nearby++;
      } else {
        entry.reads++;
        // Old logs lack request-local attribution. Never count them as unprompted.
        if (typeof afterHint === 'boolean') {
          const key = afterHint ? 'readsAfterHint' : 'readsWithoutHint';
          entry[key] = (entry[key] ?? 0) + 1;
        }
      }
      refs.set(ref, entry);
      events++;
    } catch { unreadable++; }
  }
  return { events, unreadable, refs: [...refs.values()].sort((a, b) =>
    (b.hints + b.reads) - (a.hints + a.reads) || a.ref.localeCompare(b.ref)) };
}
