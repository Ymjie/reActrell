#!/usr/bin/env node
/** Command hook entry for Codex CLI and Claude Code. Never fails the host's turn. */
import { rootAt } from '../lib/files.mjs';

const HOSTS = { codex: './codex.mjs', claude: './claude.mjs' };

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

async function main() {
  const host = process.argv[2];
  const mapper = HOSTS[host];
  if (!mapper) return;
  const root = await rootAt(process.env.CLAUDE_PROJECT_DIR || process.env.CODEX_PROJECT_DIR || process.cwd());
  const cwd = await rootAt(process.cwd()).catch(() => undefined);
  if (cwd && cwd !== root) return;
  const event = await readStdin();
  if (!event || typeof event !== 'object') return;
  const { handle } = await import(mapper);
  const text = await handle(root, event);
  if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: {
    hookEventName: event.hook_event_name, additionalContext: text,
  } }));
}

main().catch(() => process.exit(0));
