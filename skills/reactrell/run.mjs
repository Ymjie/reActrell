#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createReadStream } from 'node:fs';
import { resolve } from 'node:path';
import { distinguish } from './lab.mjs';
import { assess } from './lib/assess.mjs';
import { bytes, canonicalProjectPath, hash, requireThat, rootAt } from './lib/files.mjs';
import { eligible, parseRef, rank, RELATIONS, RECALL_SITUATIONS, SITUATIONS } from './lib/match.mjs';
import { withUpdates } from './lib/view.mjs';
import { usageEnabled, usageSummary } from './lib/usage.mjs';
import { Workshop } from './lib/workspace.mjs';

const usage = `reActrell · run from the target project root, or add --project DIR
  keep NAME --summary TEXT [--file FILE]   publish a new text-only method or --need; default: piped stdin
                               triggers: --on PHRASE | --path GLOB | --signal TEXT | --error TEXT
                               --when SITUATION | --not-on PHRASE | --not-when SITUATION | --avoid TEXT | --uses NAME@N
                               links: --refines NAME@N | --limits NAME@N | --contradicts NAME@N | --resolves NEED@N
  new NAME --summary TEXT [same triggers] [--file FILE|-]   start a draft; optional Markdown
  new NAME --from NAME[@N]     copy or revise; edit the returned draft directory
                               --clear on|paths|signals|errors|uses|when|not_on|not_when|${RELATIONS.join('|')} (repeatable); --no-nearby
  inspect NAME@N               preview a draft, including every file that would be saved
  publish NAME@N --note TEXT   snapshot source, make discoverable, find related open needs/methods
  find [TEXT] [--path FILE] [--source TEXT] [--error TEXT] [--when SITUATION] [--auto]
                               search or test triggers; --auto uses only explicit triggers
  show NAME[@N]                verify snapshot and locate source, evidence and references
  list [--all]                 current cards and drafts, or all published revisions plus drafts
  SITUATION is one of: ${SITUATIONS.join(', ')}
  Only ${RECALL_SITUATIONS.join(' and ')} can trigger automatic hints.

  Advanced: discard NAME@N --yes | retire NAME@N --note TEXT | mute NAME@N | unmute NAME@N
            export NAME@N [--to DIR] | usage | distinguish FILE|- | assess FILE|-
Repeat triggers, exclusions, --uses and pinned links as needed.
--nearby opts a method into one weak lexical hint. --manual-only disables automatic discovery.
No command executes project code.`;

const str = { type: 'string' }, many = { ...str, multiple: true }, flag = { type: 'boolean' };
const metadata = { summary: str, on: many, path: many, signal: many, error: many, avoid: str, uses: many, need: flag,
  nearby: flag, 'manual-only': flag, when: many, 'not-on': many, 'not-when': many, ...Object.fromEntries(RELATIONS.map(key => [key, many])) };
const actions = {
  new: ['name', { ...metadata, from: str, clear: many, file: str, 'no-nearby': flag, 'allow-auto': flag }], keep: ['name', { ...metadata, note: str, file: str }],
  inspect: ['name@revision', {}], discard: ['name@revision', { yes: flag }],
  publish: ['name@revision', { note: str }],
  find: ['[text]', { path: many, source: str, error: many, when: many, auto: flag }], list: [null, { all: flag }],
  show: ['name', {}], retire: ['name@revision', { note: str }],
  mute: ['name@revision', {}], unmute: ['name@revision', {}],
  export: ['name@revision', { to: str }], distinguish: ['file', {}], assess: ['file', {}], usage: [null, {}],
};

function situationValues(values, label) {
  if (values === undefined) return undefined;
  requireThat(Array.isArray(values) && values.every(name => SITUATIONS.includes(name)),
    `${label} expects ${SITUATIONS.join(', ')}`);
  return values;
}

function fields(v) {
  const arrays = { on: v.on, paths: v.path, signals: v.signal, errors: v.error, uses: v.uses,
    when: v.when, not_on: v['not-on'], not_when: v['not-when'], ...Object.fromEntries(RELATIONS.map(key => [key, v[key]])) };
  for (const name of new Set(v.clear ?? [])) {
    requireThat(Object.hasOwn(arrays, name), `--clear expects one of ${Object.keys(arrays).join(', ')}`);
    requireThat(arrays[name] === undefined, `Cannot clear and supply ${name} in the same command`);
    arrays[name] = [];
  }
  requireThat(!(v.nearby && v['no-nearby']), '--nearby and --no-nearby conflict');
  requireThat(!(v['manual-only'] && v['allow-auto']), '--manual-only and --allow-auto conflict');
  arrays.when = situationValues(arrays.when, '--when');
  arrays.not_when = situationValues(arrays.not_when, '--not-when');
  return { summary: v.summary, ...arrays, avoid: v.avoid, kind: v.need ? 'need' : undefined,
    nearby: v['no-nearby'] ? false : v.nearby, manual_only: v['allow-auto'] ? false : v['manual-only'] };
}

function decodeInput(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch (error) {
    throw new Error('Input must be valid UTF-8', { cause: error });
  }
}

async function readInput(root, name, max = 512 * 1024) {
  requireThat(name !== '-' || !process.stdin.isTTY, 'Pipe input on stdin or provide a file; keep accepts --file FILE');
  const chunks = [];
  let size = 0;
  const source = name === '-' ? process.stdin : createReadStream(resolve(root, name));
  for await (const chunk of source) {
    size += chunk.length;
    requireThat(size <= max, `Input exceeds ${max} bytes`);
    chunks.push(chunk);
  }
  return decodeInput(Buffer.concat(chunks));
}

async function main([command, ...args]) {
  if (!command || ['--help', '-h', 'help'].includes(command)) return usage;
  requireThat(Object.hasOwn(actions, command), `Unknown command ${command}. Try --help`);
  const [param, options] = actions[command];
  const { values: v, positionals } = parseArgs({ args, options: { ...options, project: str }, allowPositionals: true });
  const inputOnly = command === 'find' && positionals.length === 0 &&
    (v.path?.length || v.source !== undefined || v.error?.length || v.when?.length);
  requireThat(inputOnly || positionals.length === (param ? 1 : 0), `Usage: ${command} ${param ?? ''}. Try --help`);
  const [arg] = positionals;
  if (param === 'name@revision' && !parseRef(arg).version) {
    const note = command === 'publish' ? " --note 'evidence and limits'" : command === 'retire' ? " --note 'reason'" : '';
    throw new Error(`Use the exact revision: ${command} ${arg}@N${note}. Replace N with the ${command === 'publish' ? 'draft' : 'revision'} number.`);
  }
  const root = await rootAt(v.project ?? '.');
  const workshop = new Workshop(root);
  const captured = result => ({ ...result, reactrellCapture: { operation: command, project: hash(root) } });
  const markdown = () => v.file === undefined || v.file === '-' ? readInput(root, '-', 16384)
    : bytes(resolve(root, v.file), 16384).then(decodeInput);
  switch (command) {
    case 'new': return captured(await workshop.create(arg, { ...fields(v), from: v.from }, v.file === undefined ? undefined : await markdown()));
    case 'keep': {
      const metadata = fields(v);
      return captured(await workshop.keep(arg, await markdown(), metadata, v.note));
    }
    case 'inspect': {
      const draft = await workshop.draft(arg);
      return { draft: arg, path: draft.path, card: draft.card, files: [...draft.files.keys()] };
    }
    case 'discard': return workshop.discard(arg, { yes: v.yes });
    case 'publish': return captured(await workshop.publish(arg, v.note));
    case 'list': {
      const [{ records, errors }, pending] = await Promise.all([workshop.catalog({ history: v.all }), workshop.draftCatalog()]);
      return { records, drafts: pending.drafts, errors: [...errors, ...pending.errors] };
    }
    case 'show': return workshop.show(arg);
    case 'retire': return workshop.retire(arg, v.note);
    case 'mute': return workshop.hints(arg, true);
    case 'unmute': return workshop.hints(arg, false);
    case 'export': return workshop.exportMethod(arg, v.to);
    case 'usage': return { ...await usageSummary(root), ...(!usageEnabled() && {
      notice: 'Usage logging is off by default. Start Pi or the host hooks with REACTRELL_USAGE=1 to record new events; existing logs are still readable.',
    }) };
    case 'find': {
      const paths = (await Promise.all((v.path ?? []).map(p => canonicalProjectPath(root, root, p)))).filter(Boolean);
      const situations = situationValues(v.when, '--when');
      const { records, errors } = await workshop.catalog({ hints: v.auto });
      const visible = v.auto ? eligible(records, arg, situations) : records;
      const query = { text: arg, paths, source: v.source, diagnostic: v.error, situations: situations ?? [], automatic: v.auto };
      const matches = rank(visible, query).map(hit => withUpdates(hit, visible));
      if (v.auto) return { matches, errors };
      const pending = await workshop.draftCatalog();
      const byRef = new Map(pending.drafts.map(draft => [draft.ref, draft]));
      const drafts = rank(pending.drafts, query).map(hit => ({ ...hit, draft: true, guide: byRef.get(hit.ref).guide }));
      return { matches, drafts, errors: [...errors, ...pending.errors] };
    }
    case 'distinguish': return distinguish(JSON.parse(await readInput(root, arg)));
    case 'assess': return assess(JSON.parse(await readInput(root, arg)));
  }
}

try {
  const result = await main(process.argv.slice(2));
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
} catch (error) {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
}
