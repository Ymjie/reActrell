/** Command hooks: restore and commit one policy decision under the request lock. */
import { canonicalProjectPath, isWorkshopPath } from '../lib/files.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';
import { clip, hasCaptureReceipt } from '../lib/hint.mjs';
import { CAPTURE_CALL_THRESHOLD } from '../lib/policy.mjs';
import { Request } from '../lib/request.mjs';
import { blank, hasRecallCandidates, readCaptureSession, updateCaptureSession, updateState } from '../lib/hookstate.mjs';

function emit(root, decision, read) {
  for (const event of [read, ...(decision?.usage ?? [])]) {
    if (!event) continue;
    try { recordUsageSync(root, event); } catch { /* never disturb the run */ }
  }
  return [decision?.text, decision?.captureText].filter(Boolean).join('\n\n') || undefined;
}

export async function onPrompt(root, identity, prompt) {
  const { records } = await new Workshop(root).catalog({ hints: true });
  const session = readCaptureSession(root, identity.host, identity.session, identity.agent) ?? { workUnits: 0, activated: false };
  const request = new Request(records, undefined, undefined, undefined, session);
  const decision = request.start(prompt);
  const saved = updateState(root, identity, current => current.started ? undefined : {
    ...blank(identity.host, identity.session, identity.request),
    started: true, allowed: request.records.map(r => r.ref), ...request.state,
    capturedInRequest: session.activated || request.state.capturedInRequest,
    captureHintShown: session.activated || request.state.captureHintShown,
  }, { clean: true });
  // Without a request identifier, prompt matching is safe but tool state is not.
  if (saved) {
    updateCaptureSession(root, identity.host, identity.session, identity.agent,
      state => ({ ...state, workUnits: session.workUnits, activated: session.activated, saved: session.saved === true }));
    return emit(root, decision);
  }
  return undefined;
}

export async function onTool(root, identity, observation, { context, finish = false, work, results = [] }) {
  if (!identity.session || !identity.request) return;
  const session = readCaptureSession(root, identity.host, identity.session, identity.agent) ?? { workUnits: 0, activated: false };
  const hasCandidates = hasRecallCandidates(root, identity);
  if (hasCandidates === undefined) return;
  const [path, { records }] = await Promise.all([
    canonicalProjectPath(root, root, observation?.path),
    hasCandidates ? new Workshop(root).catalog({ hints: true }) : { records: [] },
  ]);
  const countWork = !!work && work.count !== false && !(work.readOnly && isWorkshopPath(path));
  const source = clip(observation?.source);
  const diagnostic = observation?.diagnostic?.flatMap(part => clip(part));
  let decision, read;
  const saved = updateState(root, identity, state => {
    const allowed = new Set(state.allowed);
    if (!state.started) return;
    const request = new Request(records.filter(r => allowed.has(r.ref)), state, undefined,
      identity.host === 'codex' ? CAPTURE_CALL_THRESHOLD : undefined, session);
    if (work && !request.completeWork(work.id, countWork)) return;
    if (!state.capturedInRequest && results.some(result => hasCaptureReceipt(root, result))) {
      state.capturedInRequest = true;
      session.activated = true;
      session.saved = true;
    }
    if (observation) read = request.observe({ ...observation, path, source, diagnostic });
    if (finish) request.finishBatch();
    if (context) decision = request.flush({ offerCapture: countWork });
    else request.defer();
    return state;
  }, { create: false });
  if (saved) {
    updateCaptureSession(root, identity.host, identity.session, identity.agent,
      state => ({ ...state, workUnits: session.workUnits, activated: session.activated, saved: session.saved === true }));
    return emit(root, decision, read);
  }
}
