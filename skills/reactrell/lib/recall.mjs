/** Small, disposable index of task wording. Never alter or expand a published card. */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { bytes, directory, hash, putDirectory } from './files.mjs';
import { parseRef } from './match.mjs';

const INDEX = '.actrell/recall';
const limit = 48;
const common = /^(?:and|are|can|for|from|how|our|that|the|then|this|use|with|you|your|please|read|task|file|files|project|change|fix|update|help|only|work|inside|look|tests|report|result|should|must|need|want|make|code|write|review|check|run|new|existing|add|remove|create|implement)$/;
const routine = /请帮|帮我|一下|这个|那个|需要|可以|如何|怎么|完成|处理|修改|检查|修复|优化|问题|文件|项目|代码|功能|需求|任务|实现|进行|不要|其他|帮忙|请把|请给|我们|一份|一个/;

// Retain neither complete prompts nor ordered tokens. Digests are not secret:
// someone with the project could still test guesses for short phrases.
export function taskKeys(text) {
  const keys = new Set();
  if (!text || process.env.REACTRELL_RECALL === '0') return keys;
  const sample = text.slice(0, 512).normalize('NFKC').toLowerCase().trim().split(/[\r\n。！？.!?]/, 1)[0];
  if (/https?:|password|secret|api[_ -]?key|token\s*[:=]|密码|密钥/i.test(sample)) return keys;
  const add = phrase => keys.add(hash(`task-v1:${phrase}`));
  for (const [span] of sample.matchAll(/[\p{Script=Han}]{4,}|[a-z]+(?:[ -]+[a-z]+)+/gu)) {
    if (/^[a-z]/.test(span)) {
      const words = span.split(/[ -]+/);
      for (let i = 1; i < words.length && keys.size < limit; i++) {
        const pair = words.slice(i - 1, i + 1);
        if (pair.every(w => w.length >= 3 && w.length <= 24 && !common.test(w))) add(pair.join(' '));
      }
    } else {
      const chars = [...span];
      for (let i = 0; i + 4 <= chars.length && keys.size < limit; i++) {
        const phrase = chars.slice(i, i + 4).join('');
        if (!routine.test(phrase) && new Set(phrase).size >= 3) add(phrase);
      }
    }
  }
  return keys;
}

// Use only a referenced task sheet's first heading, not arbitrary source files,
// logs, or prose that happens to be returned by a tool.
export function taskHeading(path, parts, mentioned) {
  if (!/\.md$/i.test(path) || !mentioned.has(hash(path))) return '';
  return /^\s*#[ \t]+([^\r\n]{1,160})(?:\r?\n|$)/u.exec(parts[0] ?? '')?.[1] ?? '';
}

export function taskSheets(prompt) {
  const names = prompt.slice(0, 4096).match(/(?:[\w.-]+\/)*[\w.\p{Script=Han}-]+\.md\b/giu) ?? [];
  return new Set(names.slice(0, 8).map(name => hash(name.replace(/^\.\//, ''))));
}

// Only recognize a complete keep/publish receipt in already-returned Bash text.
// A `show`, a list, an error, or a mention of a ref is not a publication.
export function* publications(parts) {
  for (const part of parts) {
    if (!part.includes('{"ref":')) continue;
    for (const line of part.split('\n')) {
      if (!line.startsWith('{"ref":') || line.length > 16384) continue;
      try {
        const result = JSON.parse(line);
        const { name, version } = parseRef(result.ref, true);
        if (result.active === true && result.path === `.actrell/history/${name}/${version}/files` &&
            Array.isArray(result.related) && Array.isArray(result.errors) && !result.card) yield result.ref;
      } catch { /* ordinary output */ }
    }
  }
}

export async function remember(workshop, ref, keys) {
  if (!keys.size || process.env.REACTRELL_RECALL === '0') return;
  const { name } = parseRef(ref, true);
  const record = await workshop.record(name);
  if (record.ref !== ref || !record.active || record.card.kind !== 'method') return;
  const fingerprints = [...keys].slice(0, limit).sort();
  await putDirectory(workshop.root, `${INDEX}/${ref}`, new Map([['keys.json', JSON.stringify(fingerprints)]]));
}

// Rank only the caller's eligible, unmuted revisions. A tie is not evidence.
export async function recall(root, records, keys) {
  if (!keys.size || !records.length || process.env.REACTRELL_RECALL === '0') return;
  let index, indexed;
  try {
    index = await directory(root, INDEX);
    if (!index) return;
    indexed = new Set(await readdir(index));
  } catch { return; }
  let best, highest = 0;
  for (const { ref, card } of records) {
    if (card.kind !== 'method' || !indexed.has(ref)) continue;
    try {
      parseRef(ref, true);
      const dir = await directory(index, ref);
      if (!dir) continue;
      const saved = JSON.parse(await bytes(join(dir, 'keys.json'), 4096));
      if (!Array.isArray(saved) || saved.length > limit) continue;
      const score = new Set(saved.filter(key => keys.has(key))).size;
      if (!score || score < highest) continue;
      best = score === highest ? undefined : { ref, kind: card.kind, summary: card.summary, avoid: card.avoid,
        score: 1, via: ['similar task wording'], origin: true };
      highest = score;
    } catch { /* missing or damaged optional index: don't affect normal matching */ }
  }
  return best;
}
