/** Host-agnostic hook engine. Mappers translate a protocol event into one of these calls. */
import { createHash } from 'node:crypto';
import { canonicalProjectPath } from '../lib/files.mjs';
import { eligible, nearbyHint, rank } from '../lib/match.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';
import { BUDGET, clip, formatHits, freshFlow, guideRef, keepNote, SAMPLE_EDGE, situations } from '../lib/hint.mjs';
import { blank, updateState } from '../lib/hookstate.mjs';

const fileKey = path => createHash('sha256').update(path).digest('hex').slice(0, 16);

function flowOf(record) {
  const flow = freshFlow();
  flow.failures = record.failures ?? 0;
  flow.recoveredByEdit = record.recovered ?? false;
  flow.nudged = record.nudged ?? false;
  for (const [key, count] of Object.entries(record.files ?? {})) flow.edits.set(key, count);
  return flow;
}

async function loadCatalog(root, prompt) {
  const { records } = await new Workshop(root).catalog({ hints: true });
  return prompt === undefined ? records : eligible(records, prompt);
}

function use(root, event) {
  try { recordUsageSync(root, event); } catch { /* never disturb the run */ }
}

/**
 * A user prompt arrived. Reset the request, match against it, and return
 * additionalContext text when something matches.
 */
export async function onPrompt(root, identity, prompt, { runner }) {
  let records;
  try { records = await loadCatalog(root, prompt); }
  catch { return undefined; }

  const allowed = records.map(r => r.ref);
  const hits = rank(records, { text: prompt, automatic: true, limit: BUDGET });
  if (!hits.length) {
    const weak = nearbyHint(records, prompt, { situations: [] });
    if (weak) hits.push({ ...weak, nearby: true });
  }

  const shown = new Set();
  const text = formatHits(hits, { shown, use: event => use(root, event) });

  updateState(root, identity, () => ({
    ...blank(identity.host, identity.session, identity.request),
    allowed,
    hinted: [...shown],
  }));

  return text;
}

/**
 * A tool finished. Update state; when the event carries a context channel,
 * return hint text. `observation` holds only what the protocol explicitly
 * provided—no inferred fields.
 */
export async function onTool(root, identity, observation, { runner, context }) {
  const { path, source = '', diagnostic = [], failed = false, read = false, wrote = false } = observation;

  // Canonicalise the path so we can test it against project boundaries.
  const canonPath = path ? await canonicalProjectPath(root, root, path) : undefined;

  const record = updateState(root, identity, current => {
    if (!current.allowed) return undefined;
    const next = { ...current, files: { ...current.files } };
    if (failed) next.failures = (next.failures ?? 0) + 1;
    if (canonPath && !canonPath.startsWith('.actrell/') && !canonPath.startsWith('.agents/skills/') && wrote) {
      const key = fileKey(canonPath);
      next.files[key] = (next.files[key] ?? 0) + 1;
      if (next.failures) next.recovered = true;
    }
    return next;
  });

  // Record a guide read regardless of context availability.
  if (read && canonPath) {
    const ref = guideRef(canonPath);
    if (ref) use(root, { event: 'read', ref });
  }

  // Skip hint output when: no valid request state, or the event has no context channel.
  if (!record?.allowed?.length || !context) return undefined;

  let records;
  try { records = await loadCatalog(root); }
  catch { return undefined; }

  const live = records.filter(r => record.allowed.includes(r.ref) && !record.hinted.includes(r.ref));
  if (!live.length && !record.hinted.length) return undefined;

  const flow = flowOf(record);
  const active = situations(flow);

  const paths = canonPath && !canonPath.startsWith('.actrell/') && !canonPath.startsWith('.agents/skills/')
    ? [canonPath] : [];

  const hits = rank(live, {
    paths,
    source: (read || wrote) ? clip(typeof source === 'string' ? source : '', SAMPLE_EDGE) : [],
    diagnostic: failed ? diagnostic.flatMap(part => clip(typeof part === 'string' ? part : '', SAMPLE_EDGE)) : [],
    situations: active, automatic: true, limit: BUDGET - record.hinted.length,
  });

  const shown = new Set(record.hinted);
  const text = formatHits(hits, { shown, use: event => use(root, event) });
  const note = keepNote(flow, runner);

  if (shown.size !== record.hinted.length || flow.nudged !== record.nudged) {
    updateState(root, identity, current => ({ ...current, hinted: [...shown], nudged: flow.nudged }));
  }

  const parts = [text, note].filter(Boolean);
  return parts.length ? parts.join('\n\n') : undefined;
}
