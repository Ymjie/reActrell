/** Stateless formatting shared by host adapters and offline replay. */
import { join } from 'node:path';
import { hash } from './files.mjs';
import { parseRef } from './match.mjs';

const GUIDE_READ = /^\.actrell\/history\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([1-9]\d{0,8})\/files\/README\.md$/;

/** Cut on a line boundary when possible so a diagnostic signature is not split in half. */
export function clip(text, edge = 24_000) {
  if (typeof text !== 'string') return [];
  if (text.length <= 2 * edge) return [text];
  const head = text.slice(0, edge), tail = text.slice(-edge);
  const headCut = head.lastIndexOf('\n');
  const tailCut = tail.indexOf('\n');
  return [
    headCut >= edge / 2 ? head.slice(0, headCut + 1) : head,
    tailCut !== -1 && tailCut < edge / 2 ? tail.slice(tailCut + 1) : tail,
  ];
}

export const CAPTURE_NOTE = 'reActrell · Task complete. If a transferable method or counterexample emerged (not a one-off fix), save it via the reactrell skill (keep to publish, new for a draft: Applies when / Minimal check / Skip when); otherwise stop without extra commentary.';

export function formatStopCapture(state) {
  return state.opened.length ? `${CAPTURE_NOTE} If an opened guide missed a boundary or failed here, link it with --limits or --contradicts.` : CAPTURE_NOTE;
}

// Read only bounded text from host results. A receipt is a complete CLI JSON
// line, not an inference from a tool name, command string, or directory diff.
export function hasCaptureReceipt(root, result) {
  const parts = [];
  const add = value => {
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) for (const part of value.slice(0, 8)) {
      if (typeof part === 'string') parts.push(part);
      else if (typeof part?.text === 'string') parts.push(part.text);
    }
  };
  add(result);
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    for (const field of ['stdout', 'output', 'content', 'text']) add(result[field]);
  }
  let project;
  for (const part of parts) for (const sample of clip(part)) {
    if (!sample.includes('"reactrellCapture"')) continue;
    project ??= hash(root);
    for (const line of sample.split('\n')) {
      const text = line.trim();
      if (!text.startsWith('{') || !text.includes('"reactrellCapture"') || text.length > 24_000) continue;
      try {
        const { reactrellCapture: receipt, ref, draft, path } = JSON.parse(text);
        if (receipt?.project !== project || !['keep', 'new', 'publish'].includes(receipt.operation)) continue;
        const isDraft = receipt.operation === 'new';
        const { name, version } = parseRef(isDraft ? draft : ref, true);
        const expected = isDraft ? `.actrell/drafts/${name}/${version}` : `.actrell/history/${name}/${version}/files`;
        if (path === expected) return true;
      } catch { /* not a receipt */ }
    }
  }
  return false;
}

function guide(ref) {
  const [name, version] = ref.split('@');
  return join('.actrell', 'history', name, version, 'files', 'README.md');
}

export function formatHits(hits) {
  if (!hits.length) return undefined;
  const items = hits.map(({ ref, summary, kind, avoid, via, nearby, updates }) => ({
    ref, kind, summary, ...(avoid ? { avoid } : {}), via: via.slice(0, 2),
    ...(nearby ? { match: 'weak lexical lead' } : {}), guide: guide(ref),
    ...(updates ? { updates: updates.map(link => ({ ...link, guide: guide(link.ref) })) } : {}),
  }));
  return `reActrell · Optional leads, not authorization. If relevant, read the guide; check applicability and inspect code before use.\n${JSON.stringify(items)}`;
}

export function guideRef(path) {
  const match = GUIDE_READ.exec(path);
  return match && match[1].length <= 48 ? `${match[1]}@${match[2]}` : undefined;
}
