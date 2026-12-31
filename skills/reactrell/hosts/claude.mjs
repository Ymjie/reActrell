/** Map one Claude Code hook event (stdin JSON) to an engine call. Claude Code 2.1.293. */
import { onPrompt, onTool } from './engine.mjs';

const FILE_TOOLS = { Read: 'read', Write: 'write', Edit: 'write', Bash: 'shell' };

function text(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(part => typeof part?.text === 'string' ? part.text : '').filter(Boolean).join('\n');
  return '';
}

export async function handle(root, event, options) {
  const name = event?.hook_event_name;
  const identity = { host: 'claude', session: event?.session_id, agent: undefined, request: event?.turn_id };
  if (name === 'UserPromptSubmit') {
    const prompt = typeof event?.prompt === 'string' ? event.prompt : '';
    if (!prompt) return undefined;
    return onPrompt(root, identity, prompt, options);
  }
  if (name === 'PostToolUse' || name === 'PostToolUseFailure') {
    const tool = FILE_TOOLS[event?.tool_name];
    if (!tool) return undefined;
    const input = event?.tool_input ?? {};
    const response = event?.tool_response ?? {};
    const failed = name === 'PostToolUseFailure' || response?.is_error === true;
    const path = typeof input.file_path === 'string' ? input.file_path : undefined;
    return onTool(root, identity, {
      path, failed,
      read: tool === 'read' && !failed,
      wrote: tool === 'write' && !failed,
      source: tool === 'read' ? text(response.content ?? response.output)
        : tool === 'write' ? (typeof input.content === 'string' ? input.content : text(input.new_string)) : '',
      diagnostic: tool === 'shell' && failed ? [text(event?.error ?? response.stderr ?? response.output)] : [],
    }, { ...options, context: name === 'PostToolUse' });
  }
  return undefined;
}
