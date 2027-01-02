/** Command hooks: restore and commit a policy decision under session and request locks. */
import { canonicalProjectPath, hash, isWorkshopPath } from '../lib/files.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';
import { clip, hasCaptureReceipt } from '../lib/hint.mjs';
import { CAPTURE_CALL_THRESHOLD } from '../lib/policy.mjs';
import { Request } from '../lib/request.mjs';
import { blank, hasRecallCandidates, sweepHookState, updateCaptureSession, updateState } from '../lib/hookstate.mjs';

function emit(root, decision, read) {
  for (const event of [read, ...(decision?.usage ?? [])]) {
    if (!event) continue;
    try { recordUsageSync(root, event); } catch { /* never disturb the run */ }
  }
  return decision?.text;
}

export async function onPrompt(root, identity, prompt) {
  const { records } = await new Workshop(root).catalog({ hints: true });
  const request = new Request(records);
  const decision = request.start(prompt);
  if (!identity.session || !identity.request) return emit(root, decision);
  const saved = await updateState(root, identity, current => current.started ? undefined : {
    ...blank(identity.host, identity.session, identity.request),
    started: true, allowed: request.records.map(r => r.ref), ...request.state,
  });
  if (saved) {
    await sweepHookState(root);
    return emit(root, decision);
  }
}

export async function onTool(root, identity, observations, { context, cwd = root, finish, work, results = [], batchResults = [] }) {
  if (!identity.session || !identity.request) return;
  const hasCandidates = hasRecallCandidates(root, identity);
  if (hasCandidates === undefined) return;
  const [observed, { records }] = await Promise.all([
    Promise.all(observations.map(async observation => ({
      ...observation,
      path: await canonicalProjectPath(root, cwd, observation.path),
      source: clip(observation.source),
      diagnostic: observation.diagnostic?.flatMap(part => clip(part)),
    }))),
    hasCandidates ? new Workshop(root).catalog({ hints: true }) : { records: [] },
  ]);
  const countWork = !!work && work.count !== false && !(work.readOnly && isWorkshopPath(observed[0]?.path));
  const receipt = results.some(result => hasCaptureReceipt(root, result));
  const batchReceipts = batchResults.filter(call => hasCaptureReceipt(root, call.tool_response));
  let decision, read;
  const saved = await updateState(root, identity, state => {
    if (!state.started) return;
    const allowed = new Set(state.allowed);
    const request = new Request(records.filter(r => allowed.has(r.ref)), state);
    if (work && !request.completeWork(work.id, countWork)) return;
    for (const observation of observed) read = request.observe(observation) ?? read;
    // Claude batches can contain bare strings even for failed calls.
    if (receipt || batchReceipts.some(call => typeof call.tool_use_id === 'string' && call.tool_use_id.length > 0 &&
        call.tool_use_id.length <= 2048 && !state.batchFailedIds.includes(hash(call.tool_use_id)))) state.capturedInRequest = true;
    if (finish) request.finishBatch(finish);
    if (context) decision = request.flush();
    else request.defer();
    return state;
  }, { create: false });
  if (saved) return emit(root, decision, read);
}

export async function onStop(root, identity) {
  if (!identity.session || !identity.request) return;
  let reason;
  // Only Stop needs both locks. Replays cannot replace the next turn's baseline.
  const saved = await updateCaptureSession(root, identity, session => updateState(root, identity, state => {
    if (!state.started || state.stopEvaluated) return;
    reason = new Request([], state).stop(session, identity.host === 'codex' ? CAPTURE_CALL_THRESHOLD : undefined);
    return state;
  }, { create: false }));
  if (saved && reason) return { decision: 'block', reason };
}
