/** Map one Codex CLI hook event (stdin JSON) to an engine call. Codex 0.172.0. */
import { onPrompt, onStop, onTool } from './engine.mjs';

const FILE_TOOLS = new Map([['read_file', 'read'], ['apply_patch', 'write'], ['Bash', 'shell'], ['shell', 'shell']]);

function text(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter(part => typeof part === 'string').join('\n');
  return '';
}

// The native apply_patch input is patch text, not a shell invocation. Match
// additions against their own file only, never removals or another file's hunk.
function patchWrites(command) {
  if (command.length > 512 * 1024) return [];
  const lines = command.trim().split(/\r?\n/);
  if (lines[0] !== '*** Begin Patch' || lines.at(-1) !== '*** End Patch') return [];
  const files = new Map();
  let added;
  for (let i = 1; i < lines.length - 1; i++) {
    const line = lines[i];
    if (line === '*** End of File') continue;
    if (line.startsWith('*** ')) {
      added = undefined;
      const header = /^\*\*\* (?:Update|Add) File: (.+)$/.exec(line);
      if (!header) continue;
      const move = '*** Move to: ';
      const path = lines[i + 1].startsWith(move) ? lines[++i].slice(move.length) : header[1];
      if (files.size >= 64 && !files.has(path)) return [];
      if (!files.has(path)) files.set(path, []);
      added = files.get(path);
    } else if (added && line.startsWith('+')) added.push(line.slice(1));
  }
  return [...files].map(([path, lines]) => ({ path, wrote: true, source: lines.join('\n') }));
}

export async function handle(root, event, options) {
  const name = event?.hook_event_name;
  const identity = { host: 'codex', session: event?.session_id, agent: event?.agent_id, request: event?.turn_id };
  if (name === 'UserPromptSubmit') {
    const prompt = text(event?.prompt);
    if (!prompt) return undefined;
    return onPrompt(root, identity, prompt, options);
  }
  if (name === 'Stop') {
    if (event.stop_hook_active === true) return { continue: true };
    return (await onStop(root, identity)) ?? { continue: true };
  }
  if (name === 'PostToolUse') {
    if (typeof event.tool_name !== 'string' || !event.tool_name) return undefined;
    const tool = FILE_TOOLS.get(event.tool_name);
    const input = event.tool_input ?? {};
    const response = event.tool_response;
    const patchExit = tool === 'write' && typeof response === 'string' ? /^Exit code: (-?\d+)\r?\n/.exec(response) : null;
    // In 0.172.0 Bash sends the same bare output string for either exit status.
    // Do not classify that string (or the command) as evidence of failure.
    const failed = event.is_error === true || response?.is_error === true || response?.success === false ||
      (patchExit !== null && Number(patchExit[1]) !== 0);
    const path = typeof input.path === 'string' ? input.path
      : typeof input.file_path === 'string' ? input.file_path : undefined;
    const callId = event.tool_use_id ?? event.tool_call_id;
    const observations = [];
    if (tool === 'write' && !failed && typeof input.command === 'string') {
      observations.push(...patchWrites(input.command));
    } else if (tool) {
      observations.push({
        path, failed,
        read: tool === 'read' && !failed,
        wrote: tool === 'write' && !failed,
        source: tool === 'read' ? text(response?.output ?? response?.content ?? response)
          : typeof input.content === 'string' ? input.content : text(input.new_text),
        diagnostic: tool === 'shell' && failed ? [text(event.error ?? response?.stderr ?? response?.output ?? response)] : [],
        callId,
      });
    }
    return onTool(root, identity, observations, { ...options, context: true,
      finish: { failedCount: Number(failed), command: tool === 'shell' },
      cwd: typeof event.cwd === 'string' ? event.cwd : root,
      work: { id: typeof callId === 'string' ? callId : undefined, readOnly: tool === 'read' && !failed },
      results: failed ? [] : [response] });
  }
  return undefined;
}
