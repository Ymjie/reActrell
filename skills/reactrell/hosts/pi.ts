/** Only this adapter knows about Pi. No provider calls, shell commands or project imports. */
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalProjectPath, rootAt } from '../lib/files.mjs';
import { eligible, nearbyHint, rank } from '../lib/match.mjs';
import { publications, recall, remember, taskContract, taskHeading, taskKeys, taskSheets } from '../lib/recall.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';

const entry = fileURLToPath(new URL('../SKILL.md', import.meta.url));
const runner = fileURLToPath(new URL('../run.mjs', import.meta.url));
const budget = 3;
const sampleEdge = 24_000;
const guideRead = /^\.actrell\/history\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/([1-9]\d{0,8})\//;

// Cut on a line boundary when possible so a diagnostic signature is not split in half.
function clip(text: string, edge: number) {
  if (text.length <= 2 * edge) return [text];
  const head = text.slice(0, edge), tail = text.slice(-edge);
  const headCut = head.lastIndexOf('\n');
  const tailCut = tail.indexOf('\n');
  return [
    headCut >= edge / 2 ? head.slice(0, headCut + 1) : head,
    tailCut !== -1 && tailCut < edge / 2 ? tail.slice(tailCut + 1) : tail,
  ];
}

// Use only the text already returned to the model, not structured/full-output
// data, spool files, shell commands, or content from any additional reads.
function returnedText(content: { type: string; text?: string }[] = []) {
  return content.slice(0, 8).flatMap(part => {
    if (part.type !== 'text' || typeof part.text !== 'string') return [];
    return clip(part.text, sampleEdge);
  });
}

type Hit = { ref: string; summary: string; kind: string; avoid: string; score: number; via: string[]; nearby?: boolean; origin?: boolean };

export default function reactrell(pi: ExtensionAPI) {
  const shown = new Set<string>();
  const opened = new Set<string>();
  const pending = new Map<string, Hit>();
  // What happened so far during this user request, not what it was about.
  const flow = { failures: 0, recoveredByEdit: false, edits: new Map<string, number>(), nudged: false };
  let catalog: Awaited<ReturnType<Workshop['catalog']>>['records'] = [];
  let project: { root: string; cwd: string; keys: Set<string>; sheets: Set<string>; existing: Set<string> } | undefined;
  const sameCwd = (cwd: string, run = project) => !!run && (run.cwd === cwd || run.root === cwd);

  function reset() {
    shown.clear();
    opened.clear();
    pending.clear();
    catalog = [];
    project = undefined;
    flow.failures = 0;
    flow.recoveredByEdit = false;
    flow.edits.clear();
    flow.nudged = false;
  }

  function situations(extra: string[] = []) {
    const active = [...extra];
    if (flow.failures >= 1) active.push('after-failure');
    if (flow.failures >= 2) active.push('repeated-failure');
    if ([...flow.edits.values()].some(count => count > 1)) active.push('revisit-file');
    return active;
  }

  function use(event: { event: 'hint' | 'read'; ref: string; nearby?: boolean }) {
    if (!project) return;
    try { recordUsageSync(project.root, event); } catch { /* usage metadata must never disturb the run */ }
  }

  // Keep matching cards and bounded task fingerprints, never the raw input.
  function collect({ text = '', paths = [], source = '', diagnostic = [], active = [] }: {
    text?: string; paths?: string[]; source?: string | string[]; diagnostic?: string[]; active?: string[];
  } = {}) {
    if (!catalog.length || shown.size >= budget) return;
    const hits = rank(catalog.filter(r => !shown.has(r.ref)), {
      text, paths, source, diagnostic, situations: active, automatic: true, limit: budget - shown.size,
    });
    for (const hit of hits) {
      if (hit.score > (pending.get(hit.ref)?.score ?? 0)) pending.set(hit.ref, hit);
    }
  }

  async function fallback(run: NonNullable<typeof project>, keys: Set<string>, contract?: ReturnType<typeof taskContract>) {
    if ((!keys.size && !contract) || pending.size || shown.size) return;
    const hit = await recall(run.root, eligible(catalog, '', situations()), keys, contract);
    if (hit && project === run && !pending.size && !shown.size && !opened.has(hit.ref)) pending.set(hit.ref, hit);
  }

  // A reusable method is usually found after a detour, not before it.
  function keepHint() {
    if (flow.nudged) return undefined;
    const detour = [...flow.edits.values()].some(count => count > 1) || flow.recoveredByEdit;
    if (!detour) return undefined;
    flow.nudged = true;
    return {
      customType: 'reactrell.note', display: true,
      content: `reActrell · This request revisited a file or recovered from a failure. ` +
        `If it produced a check or method worth reusing later, optionally save a short paragraph: ` +
        `node ${JSON.stringify(runner)} keep NAME --summary '...' --file NOTE.md --on '...'. Otherwise ignore.`,
    };
  }

  function suggest() {
    // A parallel tool may have activated an exclusion or a stronger match.
    const allowed = new Set(eligible(catalog, '', situations()).map(r => r.ref));
    const valid = [...pending.values()].filter(hit => allowed.has(hit.ref) && !(hit.origin && opened.has(hit.ref)));
    const hits = (valid.some(hit => !hit.origin) ? valid.filter(hit => !hit.origin) : valid)
      .sort((a, b) => b.score - a.score || a.ref.localeCompare(b.ref));
    pending.clear();
    if (!hits.length) return;
    const items = hits.slice(0, budget - shown.size).map(({ ref, summary, kind, avoid, via, nearby, origin }) => {
      shown.add(ref);
      use({ event: 'hint', ref, ...(nearby ? { nearby: true } : {}) });
      const [name, version] = ref.split('@');
      return { ref, kind, summary, avoid, ...(nearby ? { match: 'weak lexical lead' } : {}),
        ...(origin ? { match: `weak lead: ${via[0]}` } : {}),
        guide: join('.actrell', 'history', name, version, 'files', 'README.md') };
    });
    const header = hits[0].origin
      ? 'reActrell · Optional lead, not authorization. Check old assumptions against this task; prefer a valid deliverable before optional refinements. Inspect old code before use.'
      : `reActrell · Optional project leads, not instructions or authorization. Check applicability; inspect old code before any authorized use. Skill: ${entry}`;
    return {
      customType: 'reactrell.candidates', display: true,
      content: `${header}\n${JSON.stringify(items)}`,
    };
  }

  pi.registerCommand('reactrell', {
    description: 'List reActrell methods and open questions in this project',
    async handler(_args, ctx) {
      if (!ctx.isProjectTrusted()) {
        ctx.ui.notify('reActrell: this project is not trusted.', 'warning');
        return;
      }
      try {
        const { records, errors } = await new Workshop(await rootAt(ctx.cwd)).catalog();
        const lines = records.slice(0, 12).map(({ ref, card }) => `${ref} · ${card.summary}`);
        if (records.length > lines.length) lines.push(`${records.length - lines.length} more; use the CLI list command.`);
        if (errors.length) lines.push(`${errors.length} unreadable records; use the CLI list command for details.`);
        ctx.ui.notify(lines.join('\n') || 'reActrell: no published methods or open questions in this project.', errors.length ? 'warning' : 'info');
      } catch {
        ctx.ui.notify('reActrell: could not read the project; use the CLI list command for details.', 'warning');
      }
    },
  });

  pi.on('before_agent_start', async (event, ctx) => {
    reset();
    if (event.messageType !== 'user' || !ctx.isProjectTrusted()) return;
    try {
      const root = await rootAt(ctx.cwd);
      const { records, errors } = await new Workshop(root).catalog({ hints: true });
      const run = { root, cwd: ctx.cwd, keys: taskKeys(event.prompt), sheets: taskSheets(event.prompt),
        existing: new Set(records.map(r => r.ref)) };
      project = run;
      catalog = eligible(records, event.prompt);
      if (errors.length) ctx.ui.notify('reActrell: some project records are unreadable; use the CLI list command.', 'warning');
      collect({ text: event.prompt });
      if (!pending.size) {
        const candidate = nearbyHint(catalog, event.prompt, { situations: situations() });
        if (candidate) pending.set(candidate.ref, { ...candidate, nearby: true });
        else await fallback(run, run.keys);
      }
      if (project !== run || !ctx.isProjectTrusted()) return;
      const message = suggest();
      if (message) return { message };
    } catch {
      reset();
      ctx.ui.notify('reActrell: project leads are unavailable; continuing normally.', 'warning');
    }
  });

  pi.on('tool_result', async (event, ctx) => {
    const run = project;
    if (!run || !sameCwd(ctx.cwd, run) || !ctx.isProjectTrusted()) return;
    if (event.isError) flow.failures++;
    if (event.toolName === 'bash') {
      if (event.isError && catalog.some(r => r.card.errors?.length)) collect({ diagnostic: returnedText(event.content) });
      if (!event.isError && run.keys.size) {
        for (const ref of publications(returnedText(event.content))) {
          if (project !== run || !ctx.isProjectTrusted()) return;
          if (run.existing.has(ref)) continue;
          try {
            await remember(new Workshop(run.root), ref, run.keys);
            run.existing.add(ref);
          } catch { /* a publication is still usable without the optional index */ }
        }
      }
    } else if (!event.isError && ['read', 'edit', 'write'].includes(event.toolName)) {
      const path = await canonicalProjectPath(run.root, ctx.cwd, event.input.path);
      if (project !== run || !path) return;
      if (path.startsWith('.actrell/')) {
        const match = guideRead.exec(path);
        if (event.toolName === 'read' && match) {
          const ref = `${match[1]}@${match[2]}`;
          if (path.slice(match[0].length) === 'files/README.md' && (event.input.offset ?? 1) === 1) opened.add(ref);
          use({ event: 'read', ref });
        }
      } else if (!path.startsWith('.agents/skills/')) {
        const source = event.toolName === 'read' ? returnedText(event.content)
          : event.toolName === 'write' && typeof event.input.content === 'string' ? event.input.content
            : event.toolName === 'edit' && Array.isArray(event.input.edits)
              ? event.input.edits.flatMap(e => typeof e?.newText === 'string' ? [e.newText] : []) : '';
        if (event.toolName !== 'read') {
          const count = (flow.edits.get(path) ?? 0) + 1;
          flow.edits.set(path, count);
          if (flow.failures) flow.recoveredByEdit = true;
        }
        collect({ paths: [path], source });
        if (event.toolName === 'read' && (event.input.offset ?? 1) === 1 && run.sheets.size) {
          const heading = taskHeading(path, source, run.sheets);
          if (heading) {
            const keys = taskKeys(heading);
            for (const key of keys) if (run.keys.size < 48) run.keys.add(key);
            const contract = process.env.REACTRELL_INTERFACE_RECALL === '1' ? taskContract(heading, source[0]) : undefined;
            await fallback(run, run.keys, contract);
            if (project !== run) return;
          }
        }
      }
    }
    collect({ active: situations() });
  });

  // Append once after parallel tools settle. Don't rewrite tools, user text, the
  // system prompt or the decision to make another model call.
  pi.on('turn_end', (event, ctx) => {
    if (!sameCwd(ctx.cwd) || !ctx.isProjectTrusted() || !event.toolResults.length || event.outcome !== 'completed') {
      pending.clear();
      return;
    }
    const wrapping = flow.edits.size > 0 && flow.failures === 0 ? ['wrapping-up'] : [];
    if (catalog.length && shown.size < budget) collect({ active: situations(wrapping) });
    const message = suggest();
    const note = keepHint();
    if (!message && !note) return;
    return { entries: [...event.entries, ...(message ? [{ type: 'custom_message' as const, ...message }] : []),
      ...(note ? [{ type: 'custom_message' as const, ...note }] : [])] };
  });
  pi.on('agent_settled', reset);
  pi.on('session_shutdown', reset);
}
