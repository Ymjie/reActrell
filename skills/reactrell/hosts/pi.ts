/** Only this adapter knows about Pi. No provider calls, shell commands or project imports. */
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { canonicalProjectPath, isWorkshopPath, rootAt } from '../lib/files.mjs';
import { clip, guideRef, hasCaptureReceipt } from '../lib/hint.mjs';
import { checkKey, Request } from '../lib/request.mjs';
import { recordUsageSync } from '../lib/usage.mjs';
import { Workshop } from '../lib/workspace.mjs';

async function inventory(workshop: Workshop, { hints = true } = {}) {
  const [{ records, errors }, pending] = await Promise.all([
    workshop.catalog({ hints }), workshop.draftCatalog().catch(() => ({ drafts: [], errors: ['draft inventory unavailable'] })),
  ]);
  return { records, errors: errors.length + pending.errors.length, drafts: pending.drafts };
}

// Only the text already returned to the model, not structured/full-output data,
// spool files, shell commands, or content from any additional reads.
function returnedText(content: { type: string; text?: string }[] = []) {
  return content.slice(0, 8).flatMap(part => part.type === 'text' ? clip(part.text) : []);
}

export default function reactrell(pi: ExtensionAPI) {
  let project: { root: string; cwd: string; request: Request; workshopReads: Set<string> } | undefined;
  const sameCwd = (cwd: string) => project && (project.cwd === cwd || project.root === cwd);
  let generation = 0;
  let status: { cwd: string; cards: number; drafts: number; errors: number; phase: string; request?: Request } | undefined;
  let captureProject: { cwd: string; root: string; state: { lastTurnEditedFiles: string[] } } | undefined;
  function reset() { project = undefined; generation++; }
  function resetSession() { reset(); captureProject = undefined; status = undefined; }
  function sessionCapture(cwd: string, root: string) {
    if (captureProject?.cwd !== cwd || captureProject.root !== root) {
      captureProject = { cwd, root, state: { lastTurnEditedFiles: [] } };
    }
    return captureProject.state;
  }

  function statusText(current: NonNullable<typeof status>) {
    const request = current.request;
    const stop = request?.explanation.stop;
    const capture = !request ? '' : ` cap ${request.state.capturedInRequest ? 'saved' :
      stop?.shouldCapture ? `triggered (${stop.reason})` : stop ? `skipped (${stop.reason})` : 'standby'}`;
    const handed = current.request?.explanation.handedOff ? ` ↑${current.request.explanation.handedOff}` : '';
    return `reActrell ${current.cards}c·${current.drafts}d${capture}${handed}`;
  }

  function redraw(ctx?: ExtensionContext) {
    if (!ctx?.ui.setStatus) return;
    if (!ctx.isProjectTrusted() || status?.cwd !== ctx.cwd) { ctx.ui.setStatus('reactrell', undefined); return; }
    ctx.ui.setStatus('reactrell', statusText(status));
  }

  function report(ctx: ExtensionContext, request: Request, usage: { event: string; ref: string }[]) {
    const stats = request.explanation;
    stats.handedOff += usage.length;
    usage.forEach(use);
    if (status?.request !== request) return;
    const last = stats.decisions.at(-1);
    if (stats.handedOff) status.phase = `${stats.handedOff} hints handed off`;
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
    description: 'List project methods and drafts or explain the last request (/reactrell explain)',
    async handler(args, ctx) {
      if (!ctx.isProjectTrusted()) {
        ctx.ui.notify('reActrell: this project is not trusted.', 'warning');
        return;
      }
      if (args.trim() === 'explain') {
        const current = status?.cwd === ctx.cwd ? status : undefined;
        const stats = current?.request?.explanation;
        ctx.ui.notify(current ? [
          `${statusText(current)}${current.errors ? ` · ${current.errors} unreadable` : ''}`,
          ...(stats ? [
            `Prompt exclusions: ${stats.excludedAtStart}; tool observations: ${stats.observations}; duplicates: ${stats.duplicates}; skipped delivery boundaries: ${stats.skippedBoundaries}.`,
            ...stats.decisions.map(d => `${d.stage}: ${d.candidates} candidates; ${d.excluded} excluded; ${d.seen ?? 0} already seen; ${d.reserved ?? 0} held; ${(d.budget ?? 0) + (d.bytes ?? 0)} over budget; ${d.proposed} handed off.`),
            'Handoff means submitted to Pi, not verified model receipt or use.',
          ] : ['No trusted user request observed in this session.']),
        ].join('\n') : 'reActrell: no request status for this project.', 'info');
        return;
      }
      try {
        const { records, drafts, errors } = await inventory(new Workshop(await rootAt(ctx.cwd)), { hints: false });
        const lines = [
          ...records.slice(0, 12).map(({ ref, card }) => `${ref} · ${card.summary}`),
          ...drafts.slice(0, 12).map(({ ref, card }) => `[draft] ${ref} · ${card.summary}`),
        ];
        const more = records.length + drafts.length - lines.length;
        if (more) lines.push(`${more} more; use the CLI list command.`);
        if (errors) lines.push(`${errors} unreadable records; use the CLI list command for details.`);
        ctx.ui.notify(lines.join('\n') || 'reActrell: no published cards or drafts in this project.', errors ? 'warning' : 'info');
      } catch {
        ctx.ui.notify('reActrell: could not read the project; use the CLI list command for details.', 'warning');
      }
    },
  });

  pi.on('session_start', async (_event, ctx) => {
    resetSession();
    if (!ctx.isProjectTrusted()) { redraw(ctx); return; }
    const current = generation;
    try {
      const root = await rootAt(ctx.cwd);
      const { records, errors, drafts } = await inventory(new Workshop(root));
      if (current !== generation) return;
      status = { cwd: ctx.cwd, cards: records.length, drafts: drafts.length, errors, phase: 'ready' };
    } catch {
      if (current !== generation) return;
      status = { cwd: ctx.cwd, cards: 0, drafts: 0, errors: 1, phase: 'unavailable' };
    }
    redraw(ctx);
  });

  pi.on('before_agent_start', async (event, ctx) => {
    reset();
    if (captureProject?.cwd !== ctx.cwd || !ctx.isProjectTrusted()) {
      captureProject = undefined;
      status = undefined;
    }
    if (event.messageType !== 'user' || !ctx.isProjectTrusted()) { redraw(ctx); return; }
    const current = generation;
    try {
      const root = await rootAt(ctx.cwd);
      const { records, errors, drafts } = await inventory(new Workshop(root));
      if (current !== generation || !ctx.isProjectTrusted()) return;
      sessionCapture(ctx.cwd, root);
      project = { root, cwd: ctx.cwd, request: new Request(records), workshopReads: new Set() };
      status = { cwd: ctx.cwd, cards: records.length, drafts: drafts.length, errors, phase: 'ready', request: project.request };
      const { text, usage } = project.request.start(event.prompt);
      report(ctx, project.request, usage);
      if (text) return { message: { customType: 'reactrell.candidates', display: true, content: text } };
    } catch {
      if (current !== generation) return;
      resetSession();
      status = { cwd: ctx.cwd, cards: 0, drafts: 0, errors: 1, phase: 'unavailable' };
      redraw(ctx);
    }
  });

  pi.on('tool_result', async (event, ctx) => {
    const run = project;
    if (!run || !sameCwd(ctx.cwd) || !ctx.isProjectTrusted()) return;
    const read = event.toolName === 'read';
    const fileTool = read || event.toolName === 'edit' || event.toolName === 'write';
    if (!fileTool && !event.isError && hasCaptureReceipt(run.root, event.content)) {
      run.request.state.capturedInRequest = true;
      redraw(ctx);
      try {
        const { records, drafts, errors } = await inventory(new Workshop(run.root));
        if (project === run && status?.request === run.request) {
          Object.assign(status, { cards: records.length, drafts: drafts.length, errors });
          redraw(ctx);
        }
      } catch { /* the receipt still counts */ }
    }
    if (project !== run || !ctx.isProjectTrusted()) return;
    const hasCards = run.request.records.length > 0;
    const path = (read || (fileTool && !event.isError)) ? await canonicalProjectPath(run.root, ctx.cwd, event.input?.path) : undefined;
    if (project !== run || !ctx.isProjectTrusted()) return;
    const workshopRead = read && isWorkshopPath(path);
    if (workshopRead && typeof event.toolCallId === 'string') run.workshopReads.add(event.toolCallId);
    if (read && !event.isError && !hasCards && !workshopRead) return;
    if (event.isError) {
      run.request.observe({ failed: true, command: event.toolName === 'bash',
        diagnostic: event.toolName === 'bash' && hasCards ? returnedText(event.content) : [],
        check: event.toolName === 'bash' ? checkKey('pi', event.input?.command) : undefined, callId: event.toolCallId });
      return;
    }
    if (event.toolName === 'bash') {
      const check = checkKey('pi', event.input?.command);
      run.request.observe({ command: true, check, callId: event.toolCallId });
      return;
    }
    if (!path) return;
    if (read && run.request.records.length && guideRef(path)) {
      // Refresh active/muted state before offering a linked correction. Do not
      // let a newly published version bypass this request's prompt exclusions.
      try {
        const { records } = await new Workshop(run.root).catalog({ hints: true });
        if (project !== run || !ctx.isProjectTrusted()) return;
        const active = new Set(records.map(record => record.ref));
        run.request.records = run.request.records.filter(record => active.has(record.ref));
      } catch { return; }
    }
    const source = workshopRead || !run.request.records.some(({ card }) => card.signals.length) ? ''
      : read ? returnedText(event.content)
        : event.toolName === 'write' && typeof event.input.content === 'string' ? event.input.content
          : event.toolName === 'edit' && Array.isArray(event.input.edits)
            ? event.input.edits.flatMap(e => typeof e?.newText === 'string' ? [e.newText] : []) : '';
    const feedback = run.request.observe({ path, read, wrote: !read, source, callId: event.toolCallId });
    if (feedback) use(feedback);
  });

  // Append once after parallel tools settle; never force another model call.
  pi.on('turn_end', (event, ctx) => {
    if (!project) return;
    const { request, workshopReads } = project;
    const onlyWorkshopReads = event.toolResults.every(result => workshopReads.has(result.toolCallId));
    workshopReads.clear();
    if (!sameCwd(ctx.cwd) || !ctx.isProjectTrusted() || !event.toolResults.length || event.outcome !== 'completed') {
      if (request.pending.size || request.guides.size || request.state.checksInBatch.length) request.explanation.skippedBoundaries++;
      request.pending.clear();
      request.guides.clear();
      request.state.checksInBatch = [];
      // Aborted writes must not become evidence on a retry boundary.
      request.state.edits = request.state.committedEdits ?? 0;
      request.state.failures -= request.state.batchFailures;
      request.state.batchFailures = 0;
      request.state.batchFailedIds = [];
      request.state.commandInBatch = false;
      request.state.editsInBatch = [];
      return;
    }
    // Pi resets turnIndex on every low-level retry or continuation.
    const batchId = event.messageEntryId ?? (Number.isInteger(event.turnIndex) ? String(event.turnIndex) : undefined);
    if (!request.completeWork(batchId, !onlyWorkshopReads)) return;
    request.finishBatch({ failedCount: event.toolResults.filter(result => result.isError).length,
      command: event.toolResults.some(result => result.toolName === 'bash') });
    const { text, usage } = request.flush();
    report(ctx, request, usage);
    if (text) return { entries: [...event.entries, { type: 'custom_message', customType: 'reactrell.candidates', display: true, content: text }] };
  });
  pi.on('agent_before_settle', (event, ctx) => {
    if (!project || !sameCwd(ctx.cwd) || !ctx.isProjectTrusted() || event.outcome !== 'completed' ||
        event.continue || event.context?.pendingMessages?.length) return;
    const capture = project.request.stop(sessionCapture(project.cwd, project.root));
    redraw(ctx);
    if (capture) return { continue: true,
      entries: [...event.entries, { type: 'custom_message', customType: 'reactrell.capture', display: true, content: capture }] };
  });
  pi.on('agent_settled', reset);
  pi.on('session_shutdown', (_event, ctx) => { resetSession(); redraw(ctx); });
}
