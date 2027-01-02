/** Request-local observations. Only refs, hashes, flags and counters cross hook calls. */
import { hash } from './files.mjs';
import { formatHits, formatStopCapture, guideRef } from './hint.mjs';
import { eligible, nearbyHint, rank, RECALL_SITUATIONS } from './match.mjs';
import { CAPTURE_BATCH_THRESHOLD, evaluateStopCapture, select } from './policy.mjs';
import { incoming } from './view.mjs';

export const MAX_DEFERRED = 24;
const MAX_RECENT = 32;
const recurrence = 'same-failure-after-edit';
const correctionKinds = ['contradicts', 'limits'];
const order = (a, b) => b.score - a.score || a.ref.localeCompare(b.ref);

export function initialState() {
  return { hinted: [], opened: [], files: {}, failures: 0, edits: 0, checks: [], calls: [], deferred: [], deferredGuides: [], checksInBatch: [], promptLeads: [],
    workUnits: 0, capturedInRequest: false, captureHintShown: false, stopEvaluated: false, workIds: [],
    lastBatchFailed: false, batchFailures: 0, batchFailedIds: [], backtracked: false, editCheckCycles: 0, awaitingCheck: false,
    commandInBatch: false, editsInBatch: [], editedFiles: [], lastEditBatch: {} };
}

function situations(state) {
  const active = [];
  if (state.edits && !state.failures) active.push('edited-cleanly');
  if (state.failures) active.push('after-failure');
  if (state.failures >= 2) active.push('repeated-failure');
  if (state.recurring) active.push(recurrence);
  if (Object.values(state.files).some(count => count > 1)) active.push('revisit-file');
  return active;
}

// Compare exact check inputs without interpreting shell syntax or retaining them.
export function checkKey(host, command) {
  if (typeof command === 'string' && command.trim() && command.length <= 16_384) return hash(`${host}\0${command}`);
}

function remember(list, value, key) {
  const i = list.findIndex(item => item[key] === value[key]);
  if (i !== -1) list.splice(i, 1);
  list.push(value);
  if (list.length > MAX_RECENT) list.shift();
}

export class Request {
  constructor(records, state = initialState(), policy = select) {
    this.records = records;
    this.state = state;
    this.policy = policy;
    this.pending = new Map();
    this.guides = new Set();
    this.explanation = { excludedAtStart: 0, observations: 0, duplicates: 0, skippedBoundaries: 0, handedOff: 0, decisions: [] };
  }

  collect(query, diagnostic = false) {
    const hits = rank(this.records, { ...query, automatic: true, limit: Infinity });
    for (const hit of hits) {
      const old = this.pending.get(hit.ref);
      if (!old || (diagnostic !== !!old.diagnostic ? diagnostic : hit.score > old.score)) {
        this.pending.set(hit.ref, diagnostic ? { ...hit, diagnostic: true } : hit);
      }
    }
  }

  start(text) {
    const total = this.records.length;
    // Exclusions apply to future tools and indirect updates, not just prompt hits.
    this.records = eligible(this.records, text);
    this.explanation.excludedAtStart = total - this.records.length;
    this.collect({ text });
    this.state.promptLeads = [...this.pending.values()].sort(order).slice(0, MAX_DEFERRED).map(hit => hit.ref);
    if (!this.pending.size) {
      const weak = nearbyHint(this.records, text);
      if (weak) this.pending.set(weak.ref, { ...weak, nearby: true });
    }
    return this.flush({ prompt: true });
  }

  // Only hosts with real batch boundaries provide a check identity here.
  observe({ failed, diagnostic = [], path, read, wrote, source = '', check, command = !!check, callId }) {
    const state = this.state;
    const id = typeof callId === 'string' && callId && callId.length <= 2048 ? hash(callId) : undefined;
    if (id) {
      if (state.calls.includes(id)) { this.explanation.duplicates++; return; }
      state.calls.push(id);
      if (state.calls.length > 2 * MAX_RECENT) state.calls.shift();
    }
    this.explanation.observations++;
    if (command) state.commandInBatch = true;
    const knownCheck = /^[a-f0-9]{64}$/.test(check ?? '');
    if (!failed && knownCheck) {
      remember(state.checksInBatch, { check, keys: [] }, 'check');
      return;
    }
    if (failed) {
      state.failures++;
      state.batchFailures++;
      if (id && state.batchFailedIds.length < 2 * MAX_RECENT) state.batchFailedIds.push(id);
      const informative = diagnostic.some(part => part.trim());
      if (informative) this.collect({ diagnostic }, true);
      if (!knownCheck) return;
      const signatures = new Set(this.records.flatMap(({ card }) => card.errors ?? []));
      const matched = [...signatures].filter(s => diagnostic.some(part => part.includes(s))).sort();
      const keys = matched.slice(0, MAX_RECENT).map(s => hash(`signature\0${s}`));
      if (informative) keys.push(hash(`exact\0${JSON.stringify(diagnostic)}`));
      const other = state.checksInBatch.find(entry => entry.check === check);
      // Multiple executions of one check in the same batch have no proven order.
      remember(state.checksInBatch, { check, keys: other ? [] : keys }, 'check');
      return;
    }
    if (!path || !(read || wrote)) return;
    if (path.startsWith('.actrell/')) {
      const ref = read && guideRef(path);
      if (!ref) return;
      if (!state.opened.includes(ref)) {
        state.opened.push(ref);
        if (state.opened.length > 2 * MAX_RECENT) state.opened.shift();
        this.guides.add(ref);
      }
      return { event: 'read', ref, afterHint: state.hinted.includes(ref) };
    }
    if (path.startsWith('.agents/skills/') || path.startsWith('.claude/skills/')) return;
    if (wrote) {
      const key = hash(path).slice(0, 16);
      if (!(key in state.files) && Object.keys(state.files).length >= 2 * MAX_RECENT) delete state.files[Object.keys(state.files)[0]];
      state.files[key] = Math.min(2, (state.files[key] ?? 0) + 1);
      state.edits++;
      if (!state.editsInBatch.includes(key)) {
        state.editsInBatch.push(key);
        if (state.editsInBatch.length > MAX_RECENT) state.editsInBatch.shift();
      }
    }
    this.collect({ paths: [path], source });
  }

  completeWork(id, count = true) {
    const state = this.state;
    if (id) {
      const key = hash(id);
      if (state.workIds.includes(key)) return false;
      state.workIds.push(key);
      if (state.workIds.length > 2 * MAX_RECENT) state.workIds.shift();
    }
    if (count) state.workUnits++;
    return true;
  }

  finishBatch({ failedCount = 0, command = false } = {}) {
    const state = this.state;
    state.failures += Math.max(0, failedCount - state.batchFailures);
    state.lastBatchFailed = !!(failedCount || state.batchFailures);
    // A mixed batch has no internal order. It can close an earlier write
    // phase or start a new one, but not do both in an alternating sequence.
    const closedCheck = (command || state.commandInBatch) && state.awaitingCheck;
    if (closedCheck) {
      state.editCheckCycles++;
      state.awaitingCheck = false;
    } else if (state.editsInBatch.length) state.awaitingCheck = true;
    for (const key of state.editsInBatch) {
      if (Object.hasOwn(state.lastEditBatch, key) && state.lastEditBatch[key] < state.workUnits) state.backtracked = true;
      state.editedFiles = state.editedFiles.filter(file => file !== key);
      state.editedFiles.push(key);
      state.lastEditBatch[key] = state.workUnits;
      if (state.editedFiles.length > MAX_RECENT) delete state.lastEditBatch[state.editedFiles.shift()];
    }
    state.batchFailures = 0;
    state.batchFailedIds = [];
    state.commandInBatch = false;
    state.editsInBatch = [];
    const before = state.committedEdits ?? 0;
    for (const entry of state.checksInBatch) {
      const previous = state.checks.find(other => other.check === entry.check);
      if (previous && before > previous.edits && previous.keys.some(key => entry.keys.includes(key))) state.recurring = true;
      // Same-batch writes cannot establish causality relative to this check.
      remember(state.checks, { ...entry, edits: state.edits }, 'check');
    }
    state.checksInBatch = [];
    state.committedEdits = state.edits;
  }

  // Store only bounded, project-card-derived evidence, never output or a prompt.
  defer() {
    const byRef = new Map(this.state.deferred.map(hit => [hit.ref, hit]));
    for (const { ref, score, diagnostic, via } of this.pending.values()) {
      const old = byRef.get(ref);
      if (!old || (!!diagnostic !== old.diagnostic ? diagnostic : score > old.score)) {
        byRef.set(ref, { ref, score, diagnostic: !!diagnostic, via });
      }
    }
    this.state.deferred = [...byRef.values()].sort((a, b) => Number(b.diagnostic) - Number(a.diagnostic) || order(a, b)).slice(0, MAX_DEFERRED);
    this.state.deferredGuides = [...new Set([...this.state.deferredGuides, ...this.guides])].slice(0, MAX_DEFERRED);
  }

  flush({ prompt = false } = {}) {
    const state = this.state;
    const active = situations(state);
    if (!prompt && active.some(name => RECALL_SITUATIONS.includes(name))) this.collect({ situations: active });
    const records = this.records.filter(r => !r.card.not_when.some(name => active.includes(name)));
    const visible = new Map(records.map(r => [r.ref, r.card]));
    for (const { ref, score, diagnostic, via } of state.deferred) {
      const c = visible.get(ref);
      const old = this.pending.get(ref);
      if (!c || (old && (diagnostic !== !!old.diagnostic ? !diagnostic : old.score >= score))) continue;
      this.pending.set(ref, { ref, score, kind: c.kind, summary: c.summary, avoid: c.avoid, diagnostic, via });
    }
    const candidates = [...this.pending.values()].filter(hit => visible.has(hit.ref));
    const excluded = this.pending.size - candidates.length;
    const openedNow = new Set([...state.deferredGuides, ...this.guides]);
    const corrections = openedNow.size ? records.filter(({ card }) => card.kind === 'method' && correctionKinds.some(key => card[key]?.length)) : [];
    for (const target of openedNow) {
      for (const { current, relation, ...link } of incoming(corrections, target)) {
        if (current && correctionKinds.includes(relation)) candidates.push({ ...link, score: relation === 'contradicts' ? 2 : 1,
          correction: { relation, target }, via: [`${relation} ${target}`, 'opened guide'] });
      }
    }
    this.guides.clear();
    this.pending.clear();
    state.deferred = [];
    state.deferredGuides = [];
    const { hits, reasons } = this.policy({ state, records, candidates, prompt, active });
    const usage = hits.flatMap(hit => [hit, ...(hit.updates ?? [])]).map(({ ref, nearby }) => {
      state.hinted.push(ref);
      return { event: 'hint', ref, ...(nearby ? { nearby: true } : {}) };
    });
    const text = formatHits(hits);
    // The exact recurrence is fresh evidence, not a sticky match on later tools.
    state.recurring = false;
    const stage = prompt ? 'prompt' : 'tools';
    this.explanation.decisions.push({ stage, candidates: candidates.length, excluded, ...reasons, proposed: usage.length });
    if (this.explanation.decisions.length > 8) this.explanation.decisions.shift();
    return { hits, usage, text, reasons };
  }

  stop(session, threshold = CAPTURE_BATCH_THRESHOLD, stopHookActive = false) {
    const state = this.state;
    if (state.stopEvaluated || stopHookActive) return;
    const decision = evaluateStopCapture({ state, session, threshold, stopHookActive });
    state.stopEvaluated = true;
    session.lastTurnEditedFiles = [...state.editedFiles];
    this.explanation.stop = decision;
    if (decision.shouldCapture) {
      state.captureHintShown = true;
      return formatStopCapture(state);
    }
  }
}
