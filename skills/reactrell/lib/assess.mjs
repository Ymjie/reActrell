import { requireThat } from './files.mjs';

function entries(value, label, min, max) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  const pairs = Object.entries(value);
  requireThat(pairs.length >= min && pairs.length <= max && pairs.every(([key]) => key.trim() && key.length <= 120),
    `${label} must have ${min}–${max} named entries (names up to 120 characters)`);
  return pairs;
}

/** Compare stated judgments, not the underlying evidence or the options' true merits. */
export function assess(input) {
  entries(input, 'assessment', 2, 3);
  const { criteria, options, baseline, ...extra } = input;
  requireThat(!Object.keys(extra).length, 'Only criteria, options and optional baseline are supported');
  const checks = entries(criteria, 'criteria', 1, 24);
  const candidates = entries(options, 'options', 2, 12);
  requireThat(checks.every(([, kind]) => kind === 'required' || kind === 'tradeoff'),
    'Each criterion must be required or tradeoff');
  requireThat(baseline === undefined || (typeof baseline === 'string' && Object.hasOwn(options, baseline)),
    'baseline must name an option');

  const judgments = new Map(candidates.map(([name, supplied]) => {
    const observed = new Map(entries(supplied, name, 0, checks.length).map(([criterion, item]) => {
      requireThat(Object.hasOwn(criteria, criterion), `${name}: unknown criterion ${criterion}`);
      entries(item, `${name} / ${criterion}`, 1, 2);
      const { status, evidence, ...other } = item;
      requireThat(['pass', 'fail', 'unknown'].includes(status) && !Object.keys(other).length,
        `${name} / ${criterion}: expected status pass, fail or unknown`);
      requireThat((evidence === undefined && status === 'unknown') ||
        (typeof evidence === 'string' && evidence.trim() && evidence.length <= 1000),
        `${name} / ${criterion}: pass and fail need evidence (up to 1000 characters)`);
      return [criterion, { status, ...(evidence ? { evidence: evidence.trim() } : {}) }];
    }));
    return [name, checks.map(([criterion, kind]) => ({ criterion, kind, ...(observed.get(criterion) ?? { status: 'unknown' }) }))];
  }));

  const results = [...judgments].map(([name, rows]) => {
    const blockedBy = rows.filter(row => row.kind === 'required' && row.status === 'fail').map(row => row.criterion);
    const needsEvidence = rows.filter(row => row.kind === 'required' && row.status === 'unknown').map(row => row.criterion);
    const status = blockedBy.length ? 'blocked' : needsEvidence.length ? 'unresolved' : 'requirements-met';
    const result = { name, status, blockedBy, needsEvidence, judgments: rows };
    if (baseline !== undefined && baseline !== name) {
      const reference = judgments.get(baseline);
      const delta = { gains: [], losses: [], unknown: [] };
      rows.forEach(({ criterion, status: current }, i) => {
        const prior = reference[i].status;
        if (current === 'unknown' || prior === 'unknown') delta.unknown.push(criterion);
        else if (current !== prior) delta[current === 'pass' ? 'gains' : 'losses'].push(criterion);
      });
      result.vsBaseline = delta;
    }
    return result;
  });
  return { ...(baseline === undefined ? {} : { baseline }), options: results };
}
