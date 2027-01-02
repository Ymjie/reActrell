#!/usr/bin/env node
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, directory, manifest, putDirectory, requireThat, rootAt, stat } from './skills/reactrell/lib/files.mjs';

const HOOK = '.agents/skills/reactrell/hosts/hook.mjs';
const MARKER = 'reactrell-hook';

function hookCommand(root) {
  return `node ${JSON.stringify(join(root, HOOK))}`;
}

function commandGroup(root, host) {
  return { matcher: '', hooks: [{ type: 'command', command: `${hookCommand(root)} ${host}`, timeout: 10, statusMessage: MARKER }] };
}

function isOurs(group, root, host) {
  const command = group?.hooks?.[0]?.command;
  return typeof command === 'string' && command.startsWith(hookCommand(root)) && command.endsWith(` ${host}`);
}

// Merge our command groups into a hooks object, preserving everything else.
function mergeHooks(existing, root, host, events) {
  const hooks = { ...(existing ?? {}) };
  for (const event of events) {
    const list = Array.isArray(hooks[event]) ? hooks[event].filter(group => !isOurs(group, root, host)) : [];
    list.push(commandGroup(root, host));
    hooks[event] = list;
  }
  return hooks;
}

const HOSTS = {
  codex: {
    // Codex reads project hooks only from <project>/.codex/hooks.json, and the file must be
    // wrapped: { "hooks": { "UserPromptSubmit": [...] } }. A flat event map is rejected as
    // "unknown field". Events inside use PascalCase names.
    config: '.codex/hooks.json',
    events: ['UserPromptSubmit', 'PostToolUse', 'Stop'],
    read: data => data.hooks ?? {},
    write: (data, hooks) => ({ ...data, hooks }),
  },
  claude: {
    config: '.claude/settings.json',
    events: ['UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'PostToolBatch', 'Stop'],
    read: data => data.hooks ?? {},
    write: (data, hooks) => ({ ...data, hooks }),
  },
};

async function readConfig(base, spec) {
  const path = join(base, spec.config);
  const info = await stat(path);
  if (!info) return { path, raw: undefined, data: {} };
  requireThat(info.isFile(), `Refusing a linked or non-regular config: ${spec.config}`);
  const raw = await readFile(path, 'utf8');
  let data;
  try { data = JSON.parse(raw); }
  catch { requireThat(false, `Refusing unparseable config: ${spec.config}`); }
  requireThat(data && typeof data === 'object' && !Array.isArray(data), `Refusing a non-object config: ${spec.config}`);
  return { path, raw, data };
}

function renderConfig(spec, data) {
  return JSON.stringify(data, null, 2) + '\n';
}

async function writeConfig(root, spec, path, next, previous) {
  const backup = previous === undefined ? undefined : join(root, '.tmp', `${spec.config.replaceAll('/', '-')}.bak`);
  if (backup) {
    await mkdir(dirname(backup), { recursive: true });
    await writeFile(backup, previous, { flag: 'wx' });
    const current = await readFile(path, 'utf8');
    requireThat(current === previous, `Config changed during install: ${spec.config}`);
  }
  const text = renderConfig(spec, next);
  const tmp = `${path}.reactrell-tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(tmp, text, { flag: 'wx' });
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    if (backup) await rename(backup, path).catch(() => {});
    throw error;
  }
  return backup;
}

async function install() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    pi: { type: 'boolean' }, codex: { type: 'boolean' }, claude: { type: 'boolean' }, help: { type: 'boolean' } } });
  const usage = 'node install.mjs PROJECT [--pi] [--codex] [--claude]  (existing project directory)';
  if (values.help) return usage;
  requireThat(positionals.length === 1, usage);
  const root = await rootAt(positionals[0]);
  const source = fileURLToPath(new URL('./skills/reactrell/', import.meta.url));
  const skill = '.agents/skills/reactrell';
  const files = await bundle(source);
  for (const name of ['SKILL.md', 'run.mjs', 'hosts/pi.ts', 'hosts/hook.mjs', 'lab.mjs']) {
    requireThat(files.has(name), `Incomplete source: missing ${name}`);
  }
  const targets = [[skill, files]];
  if (values.claude) targets.push(['.claude/skills/reactrell', files]);
  if (values.pi) {
    targets.push(['.pi/extensions/reactrell', new Map([['index.ts',
      Buffer.from(`export { default } from '../../../${skill}/hosts/pi.ts';\n`)]])]);
  }
  const fresh = [];
  for (const [target, contents] of targets) {
    if (await directory(root, target)) {
      const existing = await bundle(join(root, target));
      requireThat(isDeepStrictEqual(manifest(existing), manifest(contents)), `Won't overwrite a different installation: ${target}`);
    } else fresh.push([target, contents]);
  }
  const hosts = ['codex', 'claude'].filter(name => values[name]);
  const configs = [];
  for (const name of hosts) configs.push([name, await readConfig(root, HOSTS[name])]);

  for (const [target, contents] of fresh) await putDirectory(root, target, contents);
  const backups = {};
  try {
    for (const [name, config] of configs) {
      const spec = HOSTS[name];
      const hooks = mergeHooks(spec.read(config.data), root, name, spec.events);
      backups[spec.config] = await writeConfig(root, spec, config.path, spec.write(config.data, hooks), config.raw);
    }
  } catch (error) {
    for (const [target] of fresh) await rm(join(root, target), { recursive: true, force: true });
    throw error;
  }
  return { project: root, installed: fresh.map(([target]) => target), skill,
    pi: !!values.pi, codex: !!values.codex, claude: !!values.claude, backups,
    next: 'Start a new session. Confirm project trust when the host asks; restart if hooks were added.' };
}

try {
  const result = await install();
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
