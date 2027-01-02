/** Command hooks: restore and commit one policy decision under the request lock. */
import { canonicalProjectPath } from '../lib/files.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';
import { clip } from '../lib/hint.mjs';
import { Request } from '../lib/request.mjs';
import { blank, updateState } from '../lib/hookstate.mjs';

function emit(root, decision, read) {
  for (const event of [read, ...(decision?.usage ?? [])]) {
    if (!event) continue;
    try { recordUsageSync(root, event); } catch { /* never disturb the run */ }
  }
  return [decision?.text, decision?.note].filter(Boolean).join('\n\n') || undefined;
}

export async function onPrompt(root, identity, prompt) {
  const { records } = await new Workshop(root).catalog({ hints: true });
  if (!records.length) return;
  const request = new Request(records);
  const decision = request.start(prompt);
  const saved = updateState(root, identity, current => current.started ? undefined : ({
    ...blank(identity.host, identity.session, identity.request),
    started: true, allowed: request.records.map(r => r.ref), ...request.state,
  }), { clean: true });
  // Without a request identifier, prompt matching is safe but tool state is not.
  if (saved || !identity.session || !identity.request) return emit(root, decision);
}

export async function onTool(root, identity, observation, { runner, context, finish = false }) {
  if (!identity.session || !identity.request) return;
  const [path, { records }] = await Promise.all([
    canonicalProjectPath(root, root, observation?.path),
    new Workshop(root).catalog({ hints: true }),
  ]);
  const source = clip(observation?.source);
  const diagnostic = observation?.diagnostic?.flatMap(part => clip(part));
  let decision, read;
  const saved = updateState(root, identity, state => {
    const allowed = new Set(state.allowed);
    const request = new Request(records.filter(r => allowed.has(r.ref)), state);
    if (!state.started) return;
    if (observation) read = request.observe({ ...observation, path, source, diagnostic });
    if (finish) request.finishBatch();
    if (context) decision = request.flush(runner);
    else request.defer();
    return state;
  });
  if (saved) return emit(root, decision, read);
}
