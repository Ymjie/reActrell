/** Command hooks: restore and commit a policy decision under session and request locks. */
import { canonicalProjectPath, isWorkshopPath } from '../lib/files.mjs';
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
  return [decision?.text, decision?.captureText].filter(Boolean).join('\n\n') || undefined;
}

export async function onPrompt(root, identity, prompt) {
  const { records } = await new Workshop(root).catalog({ hints: true });
  const request = new Request(records);
  const decision = request.start(prompt);
  if (!identity.session || !identity.request) return emit(root, decision);
  const saved = await updateCaptureSession(root, identity, () => updateState(root, identity, current => current.started ? undefined : {
    ...blank(identity.host, identity.session, identity.request),
    started: true, allowed: request.records.map(r => r.ref), ...request.state,
  }));
  if (saved) {
    await sweepHookState(root);
    return emit(root, decision);
  }
}

export async function onTool(root, identity, observations, { context, cwd = root, finish = false, work, results = [] }) {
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
  let decision, read;
  // Lock session before request; dedup and the capture decision both use fresh state.
  const saved = await updateCaptureSession(root, identity, session => updateState(root, identity, state => {
    const allowed = new Set(state.allowed);
    if (!state.started) return;
    const request = new Request(records.filter(r => allowed.has(r.ref)), state, undefined,
      identity.host === 'codex' ? CAPTURE_CALL_THRESHOLD : undefined, session);
    if (work && !request.completeWork(work.id, countWork)) return;
    if (receipt) {
      state.capturedInRequest = true;
      session.activated = true;
      session.saved = true;
    }
    for (const observation of observed) read = request.observe(observation) ?? read;
    if (finish) request.finishBatch();
    if (context) decision = request.flush({ offerCapture: countWork });
    else request.defer();
    return state;
  }, { create: false }));
  if (saved) return emit(root, decision, read);
}
