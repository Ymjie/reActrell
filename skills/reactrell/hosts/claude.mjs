/** Map Claude Code 2.1.358 hook events (stdin JSON) to the shared engine. */
import { onPrompt, onStop, onTool } from './engine.mjs';
import { canonicalProjectPath, isWorkshopPath } from '../lib/files.mjs';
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
  if (name === 'Stop') {
    if (event.stop_hook_active !== true) return onStop(root, identity);
    return;
  }
  if (name === 'PostToolBatch') {
    const tools = Array.isArray(event.tool_calls) ? event.tool_calls : [];
    const ids = tools.map(call => call?.tool_use_id);
    const cwd = typeof event.cwd === 'string' ? event.cwd : root;
    const onlyWorkshopReads = tools.length > 0 && tools.every(call => call?.tool_name === 'Read' && !call.is_error && !call.is_interrupt && !call.tool_response?.is_error) &&
      (await Promise.all(tools.map(call => canonicalProjectPath(root, cwd, call.tool_input?.file_path)))).every(isWorkshopPath);
    const work = tools.length ? {
      id: ids.every(id => typeof id === 'string' && id) ? JSON.stringify(ids.sort()) : undefined, count: !onlyWorkshopReads,
    } : undefined;
    const failed = call => call?.is_error === true || call?.tool_response?.is_error === true || call?.tool_response?.success === false;
    const batchResults = tools.filter(call => call && !failed(call) && call.is_interrupt !== true);
    const finish = { failedCount: tools.filter(failed).length, command: tools.some(call => call?.tool_name === 'Bash' && call.is_interrupt !== true) };
    return onTool(root, identity, [], { ...options, context: true, finish, work, batchResults });
  }
  if (name === 'PostToolUse' || name === 'PostToolUseFailure') {
    const tool = FILE_TOOLS[event?.tool_name];
    if (event.is_interrupt === true) return undefined;
    const input = event?.tool_input ?? {};
    const response = event?.tool_response ?? {};
    const failed = name === 'PostToolUseFailure' || event.is_error === true || response?.is_error === true || response?.success === false;
    if (!tool && !failed) return onTool(root, identity, [], { ...options, results: [event.tool_response] });
    const path = typeof input.file_path === 'string' ? input.file_path : undefined;
    return onTool(root, identity, [{
      path, failed,
      read: tool === 'read' && !failed,
      wrote: tool === 'write' && !failed,
      source: tool === 'read' ? text(response.content ?? response.output)
        : tool === 'write' ? (typeof input.content === 'string' ? input.content : text(input.new_string)) : '',
      diagnostic: tool === 'shell' && failed ? [text(event?.error ?? response.stderr ?? response.output ?? response)] : [],
      command: tool === 'shell',
      check: tool === 'shell' ? checkKey('claude', input.command) : undefined,
      callId: event.tool_use_id,
    }], { ...options, cwd: typeof event.cwd === 'string' ? event.cwd : root, context: false, results: failed ? [] : [event.tool_response] });
  }
  return undefined;
}
