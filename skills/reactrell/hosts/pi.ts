/** Only this adapter knows about Pi. No provider calls, shell commands or project imports. */
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { fileURLToPath } from 'node:url';
import { canonicalProjectPath, rootAt } from '../lib/files.mjs';
import { clip, guideRef } from '../lib/hint.mjs';
import { checkKey, Request } from '../lib/request.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';

const runner = fileURLToPath(new URL('../run.mjs', import.meta.url));

// Only the text already returned to the model, not structured/full-output data,
// spool files, shell commands, or content from any additional reads.
function returnedText(content: { type: string; text?: string }[] = []) {
  return content.slice(0, 8).flatMap(part => part.type === 'text' ? clip(part.text) : []);
}

export default function reactrell(pi: ExtensionAPI) {
  let project: { root: string; cwd: string; request: Request } | undefined;
  const sameCwd = (cwd: string) => project && (project.cwd === cwd || project.root === cwd);
  let generation = 0;
  let status: { cwd: string; cards: number; errors: number; phase: string; stats?: Request['explanation'] } | undefined;
  function reset() { project = undefined; generation++; }

  function redraw(ctx?: ExtensionContext) {
    if (!ctx?.ui.setStatus) return;
    if (!ctx.isProjectTrusted() || status?.cwd !== ctx.cwd) { ctx.ui.setStatus('reactrell', undefined); return; }
    ctx.ui.setStatus('reactrell', `reActrell · ${status.cards} cards · ${status.phase}`);
  }

  function report(ctx: ExtensionContext, request: Request, usage: { event: string; ref: string }[], note?: string) {
    const stats = request.explanation;
    stats.handedOff += usage.length;
    stats.notes += Number(!!note);
    usage.forEach(use);
    if (!status || status.stats !== stats) return;
    const last = stats.decisions.at(-1);
    if (stats.handedOff || stats.notes) status.phase = `${stats.handedOff} hints${stats.notes ? ' + save note' : ''} handed off`;
    else if (!status.cards) status.phase = status.errors ? 'unreadable library' : 'empty library';
    else if (last?.budget || last?.reserved || last?.bytes) status.phase = 'budget held';
    else if (stats.excludedAtStart === status.cards || last?.excluded) status.phase = 'excluded';
    else status.phase = 'no match';
    redraw(ctx);
  }

  function use(event: { event: string; ref: string }) {
    if (!project) return;
    try { recordUsageSync(project.root, event); } catch { /* usage metadata must never disturb the run */ }
  }

  pi.registerCommand('reactrell', {
    description: 'List project methods or explain the last request (/reactrell explain)',
    async handler(args, ctx) {
      if (!ctx.isProjectTrusted()) {
        ctx.ui.notify('reActrell: this project is not trusted.', 'warning');
        return;
      }
      if (args.trim() === 'explain') {
        const current = status?.cwd === ctx.cwd ? status : undefined;
        const stats = current?.stats;
        ctx.ui.notify(current ? [
          `reActrell · ${current.cards} enabled cards · ${current.phase}${current.errors ? ` · ${current.errors} unreadable` : ''}`,
          ...(stats ? [
            `Prompt exclusions: ${stats.excludedAtStart}; tool observations: ${stats.observations}; duplicates: ${stats.duplicates}; skipped delivery boundaries: ${stats.skippedBoundaries}.`,
            ...stats.decisions.map(d => `${d.stage}: ${d.candidates} candidates; ${d.excluded} excluded; ${d.seen ?? 0} already seen; ${d.reserved ?? 0} held; ${(d.budget ?? 0) + (d.bytes ?? 0)} over budget; ${d.proposed} handed off.`),
            'Handoff means submitted to Pi, not verified model receipt or use.',
          ] : ['No trusted user request observed in this session.']),
        ].join('\n') : 'reActrell: no request status for this project.', 'info');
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

  pi.on('session_start', async (_event, ctx) => {
    if (!ctx.isProjectTrusted()) { redraw(ctx); return; }
    const current = generation;
    try {
      const { records, errors } = await new Workshop(await rootAt(ctx.cwd)).catalog({ hints: true });
      if (current !== generation) return;
      status = { cwd: ctx.cwd, cards: records.length, errors: errors.length, phase: 'ready' };
    } catch {
      if (current !== generation) return;
      status = { cwd: ctx.cwd, cards: 0, errors: 1, phase: 'unavailable' };
    }
    redraw(ctx);
  });

  pi.on('before_agent_start', async (event, ctx) => {
    reset();
    if (event.messageType !== 'user' || !ctx.isProjectTrusted()) { redraw(ctx); return; }
    const current = generation;
    try {
      const root = await rootAt(ctx.cwd);
      const { records, errors } = await new Workshop(root).catalog({ hints: true });
      if (current !== generation || !ctx.isProjectTrusted()) return;
      project = { root, cwd: ctx.cwd, request: new Request(records) };
      status = { cwd: ctx.cwd, cards: records.length, errors: errors.length, phase: 'ready', stats: project.request.explanation };
      const { text, usage } = project.request.start(event.prompt);
      report(ctx, project.request, usage);
      if (text) return { message: { customType: 'reactrell.candidates', display: true, content: text } };
    } catch {
      if (current !== generation) return;
      reset();
      status = { cwd: ctx.cwd, cards: 0, errors: 1, phase: 'unavailable' };
      redraw(ctx);
    }
  });

  pi.on('tool_result', async (event, ctx) => {
    const run = project;
    if (!run || !sameCwd(ctx.cwd) || !ctx.isProjectTrusted()) return;
    if (event.isError) {
      run.request.observe({ failed: true, diagnostic: event.toolName === 'bash' ? returnedText(event.content) : [],
        check: event.toolName === 'bash' ? checkKey('pi', event.input?.command) : undefined, callId: event.toolCallId });
      return;
    }
    if (event.toolName === 'bash') {
      const check = checkKey('pi', event.input?.command);
      if (check) run.request.observe({ check, callId: event.toolCallId });
      return;
    }
    if (!['read', 'edit', 'write'].includes(event.toolName)) return;
    const path = await canonicalProjectPath(run.root, ctx.cwd, event.input.path);
    if (project !== run || !path || !ctx.isProjectTrusted()) return;
    const read = event.toolName === 'read';
    if (read && guideRef(path)) {
      // Refresh active/muted state before offering a linked correction. Do not
      // let a newly published version bypass this request's prompt exclusions.
      try {
        const { records } = await new Workshop(run.root).catalog({ hints: true });
        if (project !== run || !ctx.isProjectTrusted()) return;
        const active = new Set(records.map(record => record.ref));
        run.request.records = run.request.records.filter(record => active.has(record.ref));
      } catch { return; }
    }
    const source = read ? returnedText(event.content)
      : event.toolName === 'write' && typeof event.input.content === 'string' ? event.input.content
        : event.toolName === 'edit' && Array.isArray(event.input.edits)
          ? event.input.edits.flatMap(e => typeof e?.newText === 'string' ? [e.newText] : []) : '';
    const feedback = run.request.observe({ path, read, wrote: !read, source, callId: event.toolCallId });
    if (feedback) use(feedback);
  });

  // Append once after parallel tools settle; never force another model call.
  pi.on('turn_end', (event, ctx) => {
    if (!project) return;
    const request = project.request;
    if (!sameCwd(ctx.cwd) || !ctx.isProjectTrusted() || !event.toolResults.length || event.outcome !== 'completed') {
      if (request.pending.size || request.guides.size || request.state.checksInBatch.length) request.explanation.skippedBoundaries++;
      request.pending.clear();
      request.guides.clear();
      request.state.checksInBatch = [];
      // Aborted writes must not become evidence on a retry boundary.
      request.state.edits = request.state.committedEdits ?? 0;
      return;
    }
    request.finishBatch();
    const { text, note, usage } = request.flush(runner);
    report(ctx, request, usage, note);
    if (!text && !note) return;
    const entry = (customType: string, content: string) => ({ type: 'custom_message' as const, customType, display: true, content });
    return { entries: [...event.entries, ...(text ? [entry('reactrell.candidates', text)] : []),
      ...(note ? [entry('reactrell.note', note)] : [])] };
  });
  pi.on('agent_settled', reset);
  pi.on('session_shutdown', (_event, ctx) => { reset(); status = undefined; redraw(ctx); });
}
