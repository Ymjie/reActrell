/** Decide when to intervene. No host protocol, filesystem, or model calls. */
import { formatHits } from './hint.mjs';
import { withUpdates } from './view.mjs';

export const BUDGET = 3;
export const HINT_BYTES = 4096;
export const CAPTURE_BATCH_THRESHOLD = 8;
export const CAPTURE_CALL_THRESHOLD = 15;

export function evaluateStopCapture({ state, session, threshold, stopHookActive = false }) {
  const skip = reason => ({ shouldCapture: false, reason });
  const capture = reason => ({ shouldCapture: true, reason });
  if (stopHookActive || state.captureHintShown) return skip('already-reviewed');
  if (state.capturedInRequest) return skip('saved');
  if (state.lastBatchFailed) return skip('last-batch-failed');
  if (state.failures >= 1 && state.workUnits >= 2) return capture('friction-recovery');
  if (state.backtracked) return capture('backtrack');
  if (state.editCheckCycles >= 2) return capture('edit-check-loop');
  if (session.lastTurnEditedFiles?.some(path => state.editedFiles?.includes(path))) return capture('cross-turn-revisit');
  if (state.workUnits >= threshold) return capture('deep-effort');
  return skip('linear');
}
const recurrence = 'same-failure-after-edit';
const priority = hit => hit.correction ? 4 : hit.when?.includes(recurrence) ? 3 : hit.diagnostic ? 2 : 0;

function correctionOnly(hit, [{ relation, ...update }]) {
  return { ...update, via: [`${relation} ${hit.ref}`, hit.via[0]] };
}

export function select({ state, records, candidates, prompt }) {
  const seen = new Set([...state.hinted, ...state.opened]);
  const available = records.filter(r => !seen.has(r.ref));
  const ranked = candidates.filter(hit => !seen.has(hit.ref)).sort((a, b) =>
    priority(b) - priority(a) || b.score - a.score || a.ref.localeCompare(b.ref));
  const corrections = new Set(ranked.filter(hit => hit.correction).map(hit => hit.correction.target));
  const hits = [];
  const reasons = { seen: candidates.length - ranked.length, reserved: 0, budget: 0, bytes: 0, duplicateCorrection: 0 };
  let remaining = BUDGET - state.hinted.length;
  for (const hit of ranked) {
    if (seen.has(hit.ref)) { reasons.seen++; continue; }
    // Leave one slot at prompt time. A lower-ranked prompt lead seeing an
    // ordinary file/situation match must not drain that slot when an unseen
    // diagnostic remains possible. A tool-only lead does not depend on any
    // unrelated card elsewhere in the catalog.
    const reserve = Number(prompt || (!priority(hit) && state.promptLeads.includes(hit.ref) && records.some(r =>
      !seen.has(r.ref) && (r.card.errors?.length || r.card.when.includes(recurrence)))));
    if (remaining <= 0) { reasons.budget++; continue; }
    if (remaining <= reserve) { reasons.reserved++; continue; }
    if (hit.correction && !corrections.has(hit.correction.target)) { reasons.duplicateCorrection++; continue; }
    const slots = remaining - reserve;
    // Corrections to an opened guide are a single direct link, not a traversal.
    let item = hit.correction ? hit : withUpdates(hit, available.filter(r => !seen.has(r.ref)), 1);
    const size = candidate => Buffer.byteLength(formatHits([...hits, candidate]));
    if (item.updates && (slots === 1 || size(item) > HINT_BYTES)) item = correctionOnly(hit, item.updates);
    if (size(item) > HINT_BYTES) { reasons.bytes++; continue; }
    hits.push(item);
    if (hit.correction) corrections.delete(hit.correction.target);
    for (const { ref } of [item, ...(item.updates ?? [])]) {
      seen.add(ref);
      remaining--;
    }
  }
  return { hits, reasons };
}
