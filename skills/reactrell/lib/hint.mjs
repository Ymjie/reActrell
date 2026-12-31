/** Stateless hint formatting shared by host adapters. No I/O, no host knowledge. */
import { join } from 'node:path';

export const BUDGET = 3;
export const SAMPLE_EDGE = 24_000;
const GUIDE_READ = /^\.actrell\/history\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([1-9]\d{0,8})\//;

/** Cut on a line boundary when possible so a diagnostic signature is not split in half. */
export function clip(text, edge = SAMPLE_EDGE) {
  if (typeof text !== 'string' || text.length <= 2 * edge) return [text ?? ''];
  const head = text.slice(0, edge), tail = text.slice(-edge);
  const headCut = head.lastIndexOf('\n');
  const tailCut = tail.indexOf('\n');
  return [
    headCut >= edge / 2 ? head.slice(0, headCut + 1) : head,
    tailCut !== -1 && tailCut < edge / 2 ? tail.slice(tailCut + 1) : tail,
  ];
}

/** Situations derived from observed flow, exactly as the Pi adapter computes them. */
export function situations(flow) {
  const active = [];
  if (flow.edits.size && !flow.failures) active.push('edited-cleanly');
  if (flow.failures >= 1) active.push('after-failure');
  if (flow.failures >= 2) active.push('repeated-failure');
  if ([...flow.edits.values()].some(count => count > 1)) active.push('revisit-file');
  return active;
}

export function freshFlow() {
  return { failures: 0, recoveredByEdit: false, edits: new Map(), nudged: false };
}

/** A one-time detour reminder, or undefined. Mutates flow.nudged. */
export function keepNote(flow, runner) {
  if (flow.nudged) return undefined;
  const detour = [...flow.edits.values()].some(count => count > 1) || flow.recoveredByEdit;
  if (!detour) return undefined;
  flow.nudged = true;
  const shellRunner = `'${runner.replaceAll("'", "'\\''")}'`;
  return `reActrell · If this detour yielded a reusable method, keep it via stdin. Choose a narrow ` +
    `--path, --signal, --error or --when; use --on only for a distinctive request phrase. Otherwise ignore.\n` +
    `node ${shellRunner} keep NAME --summary '...' <<'RA_NOTE'\n` +
    `Applies when / skip when: ...\nCheck: ...\nPass or rule out when: ...\nRA_NOTE`;
}

/** Format ranked hits into the hint text the model sees. Records usage via `use`. */
export function formatHits(hits, { shown, use }) {
  const items = hits.slice(0, BUDGET - shown.size).map(({ ref, summary, kind, avoid, via, nearby }) => {
    shown.add(ref);
    use({ event: 'hint', ref, ...(nearby ? { nearby: true } : {}) });
    const [name, version] = ref.split('@');
    return { ref, kind, summary, ...(avoid ? { avoid } : {}), via: via.slice(0, 2),
      ...(nearby ? { match: 'weak lexical lead' } : {}),
      guide: join('.actrell', 'history', name, version, 'files', 'README.md') };
  });
  if (!items.length) return undefined;
  return `reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability and inspect code before use.\n${JSON.stringify(items)}`;
}

/** The ref of a kept-method guide that was read, or undefined. */
export function guideRef(path) {
  const match = GUIDE_READ.exec(path);
  return match ? `${match[1]}@${match[2]}` : undefined;
}
