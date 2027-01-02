/** Compare intervention rules on the same normalized, explicitly supplied observations. */
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isWorkshopPath } from '../skills/reactrell/lib/files.mjs';
import { card, parseRef } from '../skills/reactrell/lib/match.mjs';
import { checkKey, Request } from '../skills/reactrell/lib/request.mjs';
import { select } from '../skills/reactrell/lib/policy.mjs';
import { incoming } from '../skills/reactrell/lib/view.mjs';

// Baseline policy only, not a frozen copy of the old matcher or host adapters.
function eager({ candidates, state }) {
  const hits = candidates.filter(hit => !state.hinted.includes(hit.ref))
    .sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref)).slice(0, 3 - state.hinted.length);
  return { hits };
}

function run(records, { prompt, steps }, baseline) {
  const metrics = { promptHints: 0, hints: 0, hintsAfterRead: 0, missedUpdates: 0, unqualifiedContradictions: 0,
    notes: 0, bytes: 0, estimatedTokens: 0, timeline: [] };
  let visible;
  const request = new Request(records, undefined, context => {
    visible = context.records;
    return baseline ? eager(context) : select(context);
  });
  function count({ hits, usage, text, reasons }, expected = []) {
    const shown = usage.map(event => event.ref);
    const seen = new Set([...request.state.hinted, ...request.state.opened]);
    metrics.hints += shown.length;
    metrics.hintsAfterRead += shown.filter(ref => request.state.opened.includes(ref)).length;
    for (const hit of hits) {
      const missing = incoming(visible, hit.ref).filter(link => !seen.has(link.ref));
      metrics.missedUpdates += missing.length;
      if (missing.some(link => link.relation === 'contradicts')) metrics.unqualifiedContradictions++;
    }
    metrics.bytes += Buffer.byteLength(text ?? '');
    metrics.timeline.push({ shown, missed: expected.filter(ref => !shown.includes(ref)),
      ...(reasons ? { reasons } : {}) });
  }
  count(request.start(prompt));
  metrics.promptHints = metrics.hints;
  for (const { tools, expect, context = true } of steps) {
    for (const { check, ...tool } of tools) {
      request.observe({ ...tool, check: checkKey('replay', check) });
    }
    if (!context) {
      if (!baseline) request.defer();
      request.pending.clear();
      request.guides.clear();
      count({ hits: [], usage: [] }, expect);
      continue;
    }
    const completedWork = tools.some(tool => !(tool.read && isWorkshopPath(tool.path)));
    if (completedWork) request.completeWork();
    request.finishBatch();
    count(request.flush(), expect);
  }
  if (!baseline) {
    const captureText = request.stop({ lastTurnEditedFiles: [] });
    if (captureText) {
      metrics.notes++;
      metrics.bytes += Buffer.byteLength(captureText);
    }
    metrics.stop = request.explanation.stop;
  }
  metrics.estimatedTokens = Math.ceil(metrics.bytes / 4);
  return metrics;
}

export function replay(trace) {
  const records = Object.entries(trace.cards).map(([ref, data]) => {
    parseRef(ref, true);
    return { ref, card: card(data) };
  });
  return { id: trace.id, eager: run(records, trace, true), current: run(records, trace, false) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2] ?? new URL('./replay.json', import.meta.url);
  const traces = JSON.parse(await readFile(path, 'utf8'));
  for (const trace of traces) console.log(JSON.stringify(replay(trace)));
}
