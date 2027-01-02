/** Stateless formatting shared by host adapters and offline replay. */
import { join } from 'node:path';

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

export function keepNote(runner) {
  const shellRunner = `'${runner.replaceAll("'", "'\\''")}'`;
  return `reActrell · If this detour yielded a reusable method, keep it via stdin. Choose a narrow ` +
    `--path, --signal, --error or --when; use --on only for a distinctive request phrase. Otherwise ignore.\n` +
    `node ${shellRunner} keep NAME --summary '...' <<'RA_NOTE'\n` +
    `Applies when / skip when: ...\nMinimal check: ...\nWhat would rule it out: ...\nRA_NOTE`;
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
