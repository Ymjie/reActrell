import { join } from 'node:path';
import { readdir, rm, rmdir } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { bundle, bytes, directory, manifest, putDirectory, requireThat } from './files.mjs';
import { canSuggest, card, parseRef, rank, RELATIONS } from './match.mjs';
import { incoming, withUpdates } from './view.mjs';

const WORK = '.actrell';
const HISTORY = `${WORK}/history`;
const DRAFTS = `${WORK}/drafts`;
const MUTED = `${WORK}/muted`;
const KEEP_NOTE = 'Text kept for reuse; the workshop did not verify the claims or run a check.';
const json = value => JSON.stringify(value, null, 2) + '\n';
const decode = data => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
const refOf = (name, version) => `${name}@${version}`;

function readCard(files) {
  const meta = files.get('card.json');
  requireThat(meta && meta.length <= 16384, 'Provide card.json (≤16 KiB)');
  const guide = files.get('README.md');
  requireThat(guide && new TextDecoder('utf-8', { fatal: true }).decode(guide).trim(), 'Write the method or open problem in README.md');
  return card(decode(meta));
}

function simpleName(value) {
  const { name, version } = parseRef(value);
  requireThat(!version, 'Use just the name here');
  return name;
}

// Publishing advice only: no warnings in the card schema or matching path.
function triggerWarnings(c) {
  const warnings = [];
  for (const [flag, triggers] of [['--on', c.on], ['--error', c.errors ?? []]]) {
    for (const trigger of triggers) {
      const value = trigger.normalize('NFKC').toLowerCase();
      if (/^(?:[a-z0-9]{1,3}|error|test|tests|问题|修复)$/.test(value)) {
        warnings.push(`${flag} ${JSON.stringify(trigger)} is broad; prefer a distinctive ${flag === '--on' ? 'phrase or a path/code anchor' : 'error signature'}.`);
      }
    }
  }
  return warnings;
}

function checkNote(note, example) {
  requireThat(typeof note === 'string' && note.trim() && note.length <= 600,
    `Add a nonempty --note (≤600 characters). For example: ${example}`);
}

function relatedTo(c, records) {
  const other = records.filter(r => r.active && r.card.kind !== c.kind);
  return rank(other, { text: [c.summary, ...c.on].join(' '), pathPatterns: c.paths,
    source: c.signals.join('\n'), diagnostic: c.errors ?? [], limit: 3 });
}

// Drafts never enter automatic recall; they surface only as links on explicit lookups.
// Unlike relatedTo, same-kind drafts are kept: publishing a method should surface an
// existing method draft on the same topic so it can be merged instead of duplicated.
function relatedDrafts(c, drafts) {
  return rank(drafts, { text: [c.summary, ...c.on].join(' '), pathPatterns: c.paths,
    source: c.signals.join('\n'), diagnostic: c.errors ?? [], limit: 3 })
    .map(hit => ({ ref: hit.ref, summary: hit.summary, score: hit.score }));
}

export class Workshop {
  constructor(root) { this.root = root; }

  async versions(name) {
    const dir = await directory(this.root, `${HISTORY}/${simpleName(name)}`);
    if (!dir) return [];
    return (await readdir(dir)).filter(n => /^[1-9]\d{0,8}$/.test(n)).map(Number).sort((a, b) => b - a);
  }

  async record(selector) {
    const { name, version } = parseRef(selector);
    const n = version || (await this.versions(name))[0];
    const dir = n && await directory(this.root, `${HISTORY}/${name}/${n}`);
    requireThat(dir, `No such revision: ${selector}`);
    const data = decode(await bytes(join(dir, 'record.json'), 131072));
    requireThat(data?.ref === refOf(name, n) && typeof data.active === 'boolean', `Invalid record: ${selector}`);
    data.card = card(data.card);
    return data;
  }

  async snapshot(selector) {
    const record = await this.record(selector);
    const { name, version } = parseRef(record.ref, true);
    let source = version;
    if (record.snapshotOf !== undefined) {
      requireThat(!record.active && version > 1 && record.snapshotOf === refOf(name, version - 1),
        `Invalid retirement snapshot pointer: ${record.ref}`);
      const previous = await this.record(record.snapshotOf);
      requireThat(previous.active && previous.snapshotOf === undefined && isDeepStrictEqual(previous.files, record.files),
        `Invalid retirement snapshot source: ${record.ref}`);
      source = version - 1;
    }
    const path = `${HISTORY}/${name}/${source}/files`;
    requireThat(await directory(this.root, path), `Missing snapshot: ${record.ref}`);
    const files = await bundle(join(this.root, path));
    requireThat(isDeepStrictEqual(manifest(files), record.files) && isDeepStrictEqual(readCard(files), record.card),
      `Snapshot changed: ${record.ref}. Do not edit history; use new --from instead.`);
    return { record, path, files };
  }

  // Discovery reads metadata only. A broken entry cannot make other methods disappear.
  async catalog({ history = false, hints = false } = {}) {
    const dir = await directory(this.root, HISTORY);
    const muted = hints && await directory(this.root, MUTED);
    const records = [], errors = [];
    if (dir) {
      for (const name of (await readdir(dir)).sort()) {
        if (name.startsWith('.')) continue;
        try {
          const versions = await this.versions(name);
          for (const v of history ? versions : versions.slice(0, 1)) {
            const r = await this.record(refOf(name, v));
            if (!(history || r.active) || (hints && !canSuggest(r.card)) || (muted && await directory(this.root, `${MUTED}/${name}/${v}`))) continue;
            records.push({ ref: r.ref, active: r.active, latest: v === versions[0], card: r.card, note: r.note });
          }
        } catch (e) { errors.push(`${name}: ${e.message}`); }
      }
    }
    return { records, errors };
  }

  // Only explicit lookup and the human-facing status use this inventory.
  async draftCatalog() {
    const dir = await directory(this.root, DRAFTS);
    const drafts = [], errors = [];
    if (!dir) return { drafts, errors };
    for (const name of (await readdir(dir)).sort()) {
      if (name.startsWith('.')) continue;
      try {
        const folder = await directory(this.root, `${DRAFTS}/${simpleName(name)}`);
        if (!folder) continue;
        const current = (await this.versions(name))[0] ?? 0;
        for (const v of (await readdir(folder)).sort()) {
          if (!/^[1-9]\d{0,8}$/.test(v) || Number(v) <= current) continue;
          const ref = refOf(name, v);
          try {
            const path = await this.#draftPath(ref);
            const c = card(decode(await bytes(join(this.root, path, 'card.json'), 16384)));
            drafts.push({ ref, draft: true, path, guide: `${path}/README.md`, card: c });
          } catch (e) { errors.push(`draft ${ref}: ${e.message}`); }
        }
      } catch (e) { errors.push(`draft ${name}: ${e.message}`); }
    }
    return { drafts, errors };
  }

  async hints(ref, muted) {
    const { name, version } = parseRef(ref, true);
    await this.record(ref);
    const path = `${MUTED}/${name}/${version}`;
    if (muted === true) await directory(this.root, path, true);
    else if (muted === false) {
      const dir = await directory(this.root, path);
      if (dir) await rmdir(dir).catch(e => { if (e.code !== 'ENOENT') throw e; });
    }
    return { ref, muted: !!await directory(this.root, path) };
  }

  async create(name, { from, summary, on, paths, signals, errors, avoid, kind, uses, nearby, when, not_on: notOn, not_when: notWhen,
    manual_only: manualOnly, ...links } = {}, text) {
    simpleName(name);
    const latest = (await this.versions(name))[0] || 0;
    requireThat(!latest || from, `${name} exists. Use new ${name} --from ${name} to revise it.`);
    const base = from ? await this.snapshot(from) : null;
    const files = base?.files ?? new Map([['README.md', '']]);
    if (text !== undefined) files.set('README.md', text);
    const prev = base?.record.card;
    const c = card({ kind: kind ?? prev?.kind, summary: summary ?? prev?.summary,
      on: on ?? prev?.on, paths: paths ?? prev?.paths, signals: signals ?? prev?.signals, errors: errors ?? prev?.errors,
      avoid: avoid ?? prev?.avoid, uses: uses ?? prev?.uses, nearby: nearby ?? prev?.nearby, manual_only: manualOnly ?? prev?.manual_only,
      ...Object.fromEntries(RELATIONS.map(key => [key, links[key] ?? prev?.[key]])),
      when: when ?? prev?.when, not_on: notOn ?? prev?.not_on, not_when: notWhen ?? prev?.not_when, from: base?.record.ref });
    files.set('card.json', json(c));
    const path = `${DRAFTS}/${name}/${latest + 1}`;
    await putDirectory(this.root, path, files);
    const pending = await this.draftCatalog();
    const drafts = relatedDrafts(c, pending.drafts.filter(d => parseRef(d.ref).name !== name));
    const allErrors = pending.errors;
    return { draft: refOf(name, latest + 1), path, card: c,
      ...(drafts.length ? { relatedDrafts: drafts } : {}), errors: allErrors.length ? allErrors : undefined };
  }

  async #draftPath(ref) {
    const { name, version } = parseRef(ref, true);
    const path = `${DRAFTS}/${name}/${version}`;
    requireThat(await directory(this.root, path), `No such draft: ${ref}`);
    return path;
  }

  async discard(ref, { yes = false } = {}) {
    const path = await this.#draftPath(ref);
    if (yes === true) await rm(join(this.root, path), { recursive: true });
    return { draft: ref, path, discarded: yes === true };
  }

  async draft(ref) {
    const path = await this.#draftPath(ref);
    const files = await bundle(join(this.root, path));
    const c = readCard(files);
    await this.#checkReferences(c);
    return { files, path, card: c };
  }

  async #checkReferences(c) {
    const targets = new Set([c.from, ...c.uses, ...RELATIONS.flatMap(key => c[key] ?? [])].filter(Boolean));
    for (const ref of targets) {
      const { record } = await this.snapshot(ref);
      if (c.resolves?.includes(ref)) requireThat(record.card.kind === 'need', `resolves expects a need: ${ref}`);
    }
  }

  async keep(name, text, metadata, note = KEEP_NOTE) {
    simpleName(name);
    requireThat(typeof text === 'string' && text.trim() && Buffer.byteLength(text) <= 16384,
      'Provide nonempty Markdown (up to 16 KiB) from a file or stdin');
    requireThat(!(await this.versions(name)).length, `${name} exists. Use new ${name} --from ${name} to revise it.`);
    requireThat(!(await directory(this.root, `${DRAFTS}/${name}/1`)),
      `Draft ${name}@1 exists. Edit it, then run publish ${name}@1 --note 'evidence and limits'.`);
    checkNote(note, `keep ${name} --summary 'what it does' --note 'evidence and limits' with the same stdin or --file input`);
    const c = card(metadata);
    const files = new Map([['README.md', Buffer.from(text)], ['card.json', Buffer.from(json(c))]]);
    await this.#checkReferences(c);
    return this.#publish(name, 1, files, c, note);
  }

  async #commit(name, version, note, { files, previous }) {
    const ref = refOf(name, version);
    parseRef(ref, true);
    const latest = (await this.versions(name))[0] || 0;
    requireThat(latest + 1 === version, `Stale ${ref}: expected ${name}@${latest + 1}. Check history before editing.`);
    const record = files
      ? { ref, active: true, card: readCard(files), note: note.trim(), files: manifest(files) }
      : { ref, active: false, card: previous.card, note: note.trim(), files: previous.files, snapshotOf: previous.ref };
    const path = `${HISTORY}/${name}/${version}`;
    const contents = new Map([['record.json', json(record)]]);
    for (const [key, value] of files ?? []) contents.set(`files/${key}`, value);
    await putDirectory(this.root, path, contents);
    const source = files ? path : `${HISTORY}/${name}/${version - 1}`;
    return { ref, active: record.active, path: `${source}/files`, note: record.note, ...(files ? {} : { snapshotOf: previous.ref }) };
  }

  async publish(ref, note) {
    const { name, version } = parseRef(ref, true);
    checkNote(note, `publish ${ref} --note 'evidence and limits'`);
    const { files, card: c } = await this.draft(ref);
    return this.#publish(name, version, files, c, note);
  }

  async #publish(name, version, files, c, note) {
    // Compute suggestions before committing so a failed lookup never masks a successful write.
    const [{ records, errors }, pending] = await Promise.all([this.catalog(), this.draftCatalog()]);
    const drafts = relatedDrafts(c, pending.drafts.filter(d => parseRef(d.ref).name !== name));
    const related = relatedTo(c, records.filter(r => parseRef(r.ref).name !== name));
    const warnings = triggerWarnings(c);
    const result = await this.#commit(name, version, note, { files });
    return { ...result, related, ...(drafts.length ? { relatedDrafts: drafts } : {}), errors, ...(!canSuggest(c) ? { manualOnly: true } : {}), ...(warnings.length ? { warnings } : {}) };
  }

  async retire(ref, note) {
    const { name, version } = parseRef(ref, true);
    checkNote(note, `retire ${ref} --note 'why it no longer applies'`);
    const { record } = await this.snapshot(ref);
    requireThat(record.active, `Already retired: ${ref}`);
    return this.#commit(name, version + 1, note, { previous: record });
  }

  async show(selector) {
    const { record, path } = await this.snapshot(selector);
    const { records, errors } = await this.catalog({ history: true });
    const relations = incoming(records, record.ref);
    const linked = new Set(relations.map(link => link.ref));
    const users = records.filter(r => linked.has(r.ref) || r.card.from === record.ref || r.card.uses.includes(record.ref));
    const { name } = parseRef(record.ref);
    const related = relatedTo(record.card, records.filter(r => r.latest && parseRef(r.ref).name !== name));
    const revisions = (await this.versions(name)).map(version => refOf(name, version));
    return { ...withUpdates(record, records), path, guide: `${path}/README.md`, revisions,
      referencedBy: users.map(r => r.ref), relations, related, errors };
  }

  async exportMethod(ref, folder) {
    const { name, version } = parseRef(ref, true);
    const { files, record } = await this.snapshot(ref);
    requireThat(record.active && record.card.kind === 'method', 'Only an active method revision can be exported');
    const current = await this.record(name);
    requireThat(current.active, `Method ${name} is retired. Restore a revision explicitly before exporting.`);
    if (folder !== undefined) {
      requireThat(typeof folder === 'string' && !/[\\:\x00-\x1f]/.test(folder) &&
        !folder.split('/').some(s => !s || s.startsWith('.')), 'Use a new, non-hidden, project-relative directory');
      await putDirectory(this.root, folder, files);
      return { ref, folder, independentCopy: true, requires: record.card.uses };
    }
    const id = `ra-${name}-v${version}`;
    const dest = `.agents/skills/${id}`;
    const description = [record.card.summary, ...record.card.on].join(' · ').slice(0, 500);
    const guide = `---\nname: ${id}\ndescription: ${JSON.stringify(description)}\n---\n\n` +
      `Project method ${ref}. Read [the guide](method/README.md) and inspect the source in method/ before use. ` +
      `Check applicability and permissions; this is not permission to execute code.\n` +
      (record.card.avoid ? `Not applicable: ${record.card.avoid}\n` : '');
    const out = new Map([['SKILL.md', guide]]);
    for (const [key, data] of files) {
      requireThat(!/(^|\/)skill\.md$/i.test(key), 'Nested Skill not allowed in export');
      out.set('method/' + key, data);
    }
    // Re-exporting the same revision to the same Skill location is a no-op.
    // A different export already there is left untouched for the user to review.
    if (await directory(this.root, dest)) {
      const existing = await bundle(join(this.root, dest));
      requireThat(isDeepStrictEqual(manifest(existing), manifest(out)),
        `A different export already exists at ${dest}; remove it or export to another directory`);
      return { ref, skill: dest, independentCopy: true, unchanged: true, requires: record.card.uses };
    }
    await putDirectory(this.root, dest, out);
    return { ref, skill: dest, independentCopy: true, requires: record.card.uses };
  }
}
