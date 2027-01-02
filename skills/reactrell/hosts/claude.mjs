/** Map Claude Code 2.1.358 hook events (stdin JSON) to the shared engine. */
import { onPrompt, onTool } from './engine.mjs';
import { checkKey } from '../lib/request.mjs';

const FILE_TOOLS = { Read: 'read', Write: 'write', Edit: 'write', Bash: 'shell' };

function text(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(part => typeof part?.text === 'string' ? part.text : '').filter(Boolean).join('\n');
  return '';
}

export async function handle(root, event, options) {
  const name = event?.hook_event_name;
  const identity = { host: 'claude', session: event?.session_id, agent: event?.agent_id, request: event?.prompt_id };
  if (name === 'UserPromptSubmit') {
    const prompt = typeof event?.prompt === 'string' ? event.prompt : '';
    if (!prompt) return undefined;
    return onPrompt(root, identity, prompt, options);
  }
  if (name === 'PostToolBatch') return onTool(root, identity, undefined, { ...options, context: true, finish: true });
  if (name === 'PostToolUse' || name === 'PostToolUseFailure') {
    const tool = FILE_TOOLS[event?.tool_name];
    if (!tool || event.is_interrupt === true) return undefined;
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
      diagnostic: tool === 'shell' && failed ? [text(event?.error ?? response.stderr ?? response.output ?? response)] : [],
      check: tool === 'shell' ? checkKey('claude', input.command) : undefined,
      callId: event.tool_use_id,
    }, { ...options, context: false });
  }
  return undefined;
}
