import { requireThat } from './files.mjs';

function line(text, limit, label) {
  requireThat(typeof text === 'string' && text.trim().length && text.length <= limit &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text), `${label}: expected a single line of 1–${limit} characters`);
  return text.trim();
}

export function parseRef(text, pinned = false) {
  const match = typeof text === 'string' && /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:@([1-9]\d{0,8}))?$/.exec(text);
  requireThat(match && match[0] === text && match[1].length <= 48 && (!pinned || match[2]),
    `Expected ${pinned ? 'name@revision' : 'name or name@revision'} (lowercase, digits, single hyphens): ${text}`);
  return { name: match[1], version: Number(match[2] || 0) };
}

function phrases(values, label) {
  requireThat(Array.isArray(values) && values.length <= 24, `${label}: expected up to 24 strings`);
  return [...new Set(values.map(text => line(text, 120, label)))];
}

// Situations the host can observe while a request is in progress. They describe
// what is happening, not what the task is about, so a method about a blind spot can be
// offered at the moment it matters even when the user's words differ from last time.
export const SITUATIONS = ['after-failure', 'repeated-failure', 'same-failure-after-edit', 'revisit-file', 'edited-cleanly'];
export const RELATIONS = ['contradicts', 'limits', 'resolves', 'refines'];

function situationList(values, label) {
  requireThat(Array.isArray(values) && values.length <= SITUATIONS.length, `${label}: expected up to ${SITUATIONS.length} situations`);
  const unique = [...new Set(values)];
  requireThat(unique.every(name => SITUATIONS.includes(name)), `${label}: use ${SITUATIONS.join(', ')}`);
  return unique;
}

export function card(data) {
  requireThat(data && typeof data === 'object' && !Array.isArray(data), 'Expected a card object');
  const { kind = 'method', summary, on = [], paths = [], signals = [], errors = [], avoid = '', uses = [], nearby, manual_only: manualOnly, from,
    when = [], not_on: notOn = [], not_when: notWhen = [], ...links } = data;
  const invalid = Object.keys(links).filter(key => !RELATIONS.includes(key));
  requireThat(!invalid.length, `Unknown card fields: ${invalid.join(', ')}`);
  requireThat(['method', 'need'].includes(kind), 'kind must be method or need');
  const result = { kind, summary: line(summary, 180, 'summary'), on: phrases(on, 'on'),
    paths: phrases(paths, 'paths'), signals: phrases(signals, 'signals'),
    avoid: avoid === '' ? '' : line(avoid, 160, 'avoid'), uses: phrases(uses, 'uses'),
    when: situationList(when, 'when'), not_on: phrases(notOn, 'not_on'), not_when: situationList(notWhen, 'not_when') };
  for (const relation of RELATIONS) {
    if (links[relation] === undefined) continue;
    const refs = phrases(links[relation], relation);
    for (const ref of refs) parseRef(ref, true);
    if (refs.length) result[relation] = refs;
  }
  requireThat(!result.resolves || kind === 'method', 'Only a method can resolve a need');
  const signatures = phrases(errors, 'errors');
  if (signatures.length) result.errors = signatures;
  for (const p of result.paths) {
    requireThat(!p.includes('\\') && !p.includes(':') && !p.split('/').some(s => !s || s === '..' || s === '.' ||
      (s.includes('**') && s !== '**')), `Use project-relative patterns (* or **): ${p}`);
  }
  if (nearby !== undefined) {
    requireThat(typeof nearby === 'boolean', 'nearby must be a boolean');
    if (nearby) result.nearby = true;
  }
  if (manualOnly !== undefined) {
    requireThat(typeof manualOnly === 'boolean', 'manual_only must be a boolean');
    if (manualOnly) result.manual_only = true;
  }
  if (from !== undefined) result.from = from;
  for (const ref of from === undefined ? result.uses : [from, ...result.uses]) parseRef(ref, true);
  return result;
}

// Glob syntax is deliberately tiny. Never interpret model text as a regexp.
function wildcard(pattern, input, star, matches) {
  let row = [true, ...input.map(() => false)];
  for (const atom of pattern) {
    const next = [atom === star && row[0]];
    for (let i = 0; i < input.length; i++) {
      next.push(atom === star ? row[i + 1] || next[i] : row[i] && matches(atom, input[i]));
    }
    row = next;
  }
  return row[input.length];
}

export function glob(pattern, path) {
  return wildcard(pattern.split('/'), path.split('/'), '**', (p, s) =>
    p.includes('*') ? wildcard([...p], [...s], '*', (a, b) => a === b) : p === s);
}

// Walk the product of two wildcard patterns. A star can advance without
// consuming anything, or consume the same unit as the other pattern.
function overlaps(left, right, star, compatible) {
  const stride = right.length + 1;
  const pending = [[0, 0]];
  const seen = new Set();
  while (pending.length) {
    const [i, j] = pending.pop();
    const key = i * stride + j;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = left[i], b = right[j];
    if (a === undefined && b === undefined) return true;
    if (a === star) pending.push([i + 1, j]);
    if (b === star) pending.push([i, j + 1]);
    if (a !== undefined && b !== undefined && (a === star || b === star || compatible(a, b))) {
      pending.push([i + Number(a !== star), j + Number(b !== star)]);
    }
  }
  return false;
}

function pathOverlap(a, b) {
  return overlaps(a.split('/'), b.split('/'), '**', (left, right) =>
    left === right || overlaps([...left], [...right], '*', (x, y) => x === y));
}

const fold = s => s.normalize('NFKC').toLowerCase();
function tokens(text, hanSingles = false) {
  const parts = fold(text).match(/[\p{Script=Han}]+|[\p{Letter}\p{Number}]+/gu) ?? [];
  const result = new Set();
  for (const word of parts) {
    if (/\p{Script=Han}/u.test(word)) {
      const chars = [...word];
      for (let i = 0; i < chars.length; i++) {
        if (hanSingles || chars.length === 1) result.add(chars[i]);
        if (i > 0) result.add(chars[i - 1] + chars[i]);
      }
    } else if ([...word].length >= 2) result.add(word);
  }
  return result;
}

function matcher(text) {
  const asciiWord = /[a-z0-9]/;
  return phrase => {
    const term = fold(phrase);
    const start = asciiWord.test(term[0] ?? '');
    const end = asciiWord.test(term.at(-1) ?? '');
    if (!start && !end) return text.includes(term);
    for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + 1)) {
      if ((!start || !asciiWord.test(text[i - 1] ?? '')) && (!end || !asciiWord.test(text[i + term.length] ?? ''))) return true;
    }
    return false;
  };
}

function codeMatcher(parts, terms) {
  const id = /^[\p{ID_Continue}$\u200c\u200d]+$/u;
  const wanted = new Set([...terms].filter(term => id.test(term)));
  const snippets = [...terms].filter(term => !wanted.has(term));
  const matches = new Set();
  for (const source of parts) {
    if (wanted.size) {
      for (const [word] of source.matchAll(/[\p{ID_Continue}$\u200c\u200d]+/gu)) {
        if (wanted.delete(word)) matches.add(word);
        if (!wanted.size) break;
      }
    }
    for (const term of snippets) if (!matches.has(term) && source.includes(term)) matches.add(term);
    if (!wanted.size && matches.size === terms.size) break;
  }
  return term => matches.has(term);
}

// Explicit situation and relation declarations are also automatic cues.
export function canSuggest(c) {
  return !c.manual_only && !!(c.nearby || c.on?.length || c.paths?.length || c.signals?.length || c.errors?.length ||
    c.when?.length || RELATIONS.some(relation => c[relation]?.length));
}

/** Apply prompt exclusions once, without retaining user text across tool events. */
export function eligible(records, text = '', situations = []) {
  const contains = matcher(fold(text.slice(0, 16000)));
  return records.filter(({ card }) => !card.manual_only && !card.not_on?.some(contains) && !card.not_when?.some(name => situations.includes(name)));
}

/** Explicit triggers, plus fuzzy words for manual lookup. */
export function rank(records, { text = '', paths = [], pathPatterns = [], source = '', diagnostic = [],
  situations = [], automatic = false, limit = 6 } = {}) {
  const query = fold(text.slice(0, 16000));
  const prompt = matcher(query);
  const parts = typeof source === 'string' ? (source ? [source] : []) : source;
  const signal = codeMatcher(parts, parts.length ? new Set(records.flatMap(r => r.card.signals)) : new Set());
  const queryWords = automatic ? new Set() : tokens(query);
  const active = new Set(situations);
  const results = [];
  for (const { ref, card: c } of records) {
    if (automatic && c.manual_only) continue;
    // Negative triggers remove a card from automatic hints; manual lookup still
    // shows it, flagged, so the condition can be judged by the caller.
    const blockedBy = [...(c.not_on ?? []).filter(prompt), ...(c.not_when ?? []).filter(name => active.has(name))];
    if (blockedBy.length && automatic) continue;
    const observed = (c.when ?? []).filter(name => active.has(name));
    const matched = [...c.on.filter(prompt), ...c.signals.filter(signal),
      ...(c.errors ?? []).filter(signature => diagnostic.some(part => part.includes(signature)))];
    const files = c.paths.filter(pattern => paths.some(path => glob(pattern, path)) ||
      pathPatterns.some(other => pathOverlap(pattern, other)));
    const overlap = !queryWords.size ? [] : [...tokens([ref.split('@')[0], c.summary, ...c.on, ...c.signals, ...(c.errors ?? [])].join(' '), true)]
      .filter(t => queryWords.has(t));
    if (!matched.length && !files.length && !overlap.length && !observed.length) continue;
    const score = Math.min(8, overlap.length) + 10 * matched.length + 12 * files.length + 8 * observed.length;
    const entry = { ref, kind: c.kind, summary: c.summary, avoid: c.avoid, score,
      via: [...files, ...matched, ...observed, ...overlap].slice(0, 3) };
    if (observed.length) entry.when = observed;
    if (blockedBy.length) entry.suppressedBy = blockedBy;
    results.push(entry);
  }
  return results.sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref)).slice(0, limit);
}

// Only opt-in methods, only if two independent lexical clues agree, and only
// if there is a unique strongest candidate. Never use text from method bodies.
export function nearbyHint(records, prompt, { situations = [] } = {}) {
  const query = fold(prompt.slice(0, 16000));
  const contains = matcher(query);
  const words = tokens(query);
  const active = new Set(situations);
  const hits = [];
  for (const { ref, card: c } of records) {
    if (c.manual_only || !c.nearby || c.kind !== 'method') continue;
    if ((c.not_on ?? []).some(contains) || (c.not_when ?? []).some(name => active.has(name))) continue;
    // One contiguous Han span in a card is one clue, even if several of its
    // bigrams match. Separate concepts with whitespace or punctuation in the card.
    const groups = new Set(fold([c.summary, ...c.on].join(' ')).match(/[\p{Script=Han}]+|[\p{Letter}\p{Number}]+/gu));
    const via = [], spans = [];
    let separateWords = 0;
    for (const group of [...groups].sort((a, b) => b.length - a.length)) {
      if ([...group].length < 2 || via.some(clue => group.includes(clue) || clue.includes(group))) continue;
      if (/\p{Script=Han}/u.test(group)) {
        const overlap = [...tokens(group)].filter(token => words.has(token));
        if (!query.includes(group) && overlap.length < 2) continue;
        for (const anchor of query.includes(group) ? [group] : overlap) {
          for (let i = query.indexOf(anchor); i !== -1; i = query.indexOf(anchor, i + 1)) spans.push([i, i + anchor.length, group]);
        }
      } else {
        if (!contains(group)) continue;
        separateWords++;
      }
      via.push(group);
    }
    // Matching pieces of one uninterrupted expression in the query are not
    // separate clues either (even if the card listed them separately).
    let end = -1;
    const occurrences = [];
    for (const [start, stop, group] of spans.sort((a, b) => a[0] - b[0])) {
      if (start > end) occurrences.push(new Set());
      occurrences.at(-1).add(group);
      end = Math.max(end, stop);
    }
    const distinctHan = occurrences.length > 1 && new Set(occurrences.flatMap(set => [...set])).size > 1;
    if (via.length > 1 && (separateWords > 1 || (separateWords && occurrences.length) || distinctHan)) {
      hits.push({ ref, kind: c.kind, summary: c.summary, avoid: c.avoid, score: via.length, via });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return hits[0] && hits[0].score !== hits[1]?.score ? hits[0] : undefined;
}
