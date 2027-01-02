/** Map one Codex CLI hook event (stdin JSON) to an engine call. Codex 0.172.0. */
import { onPrompt, onTool } from './engine.mjs';

const FILE_TOOLS = { read_file: 'read', apply_patch: 'write', shell: 'shell' };

function text(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter(part => typeof part === 'string').join('\n');
  return '';
}

export async function handle(root, event, options) {
  const name = event?.hook_event_name;
  const identity = { host: 'codex', session: event?.session_id, agent: event?.agent_id, request: event?.turn_id };
  if (name === 'UserPromptSubmit') {
    const prompt = text(event?.prompt);
    if (!prompt) return undefined;
    return onPrompt(root, identity, prompt, options);
  }
  if (name === 'PostToolUse') {
    if (typeof event.tool_name !== 'string' || !event.tool_name) return undefined;
    const tool = FILE_TOOLS[event.tool_name];
    const input = event?.tool_input ?? {};
    const response = event?.tool_response ?? {};
    const failed = response?.is_error === true || response?.success === false;
    const path = typeof input.path === 'string' ? input.path
      : typeof input.file_path === 'string' ? input.file_path : undefined;
    const callId = event.tool_use_id ?? event.tool_call_id;
    return onTool(root, identity, tool ? {
      path, failed,
      read: tool === 'read' && !failed,
      wrote: tool === 'write' && !failed,
      source: tool === 'read' ? text(response.output ?? response.content)
        : typeof input.content === 'string' ? input.content : text(input.new_text),
      diagnostic: tool === 'shell' && failed ? [text(response.output ?? response.stderr)] : [],
      callId,
    } : undefined, { ...options, context: true,
      work: { id: typeof callId === 'string' ? callId : undefined, readOnly: tool === 'read' },
      results: failed ? [] : [event.tool_response] });
  }
  return undefined;
}
