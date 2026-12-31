import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { rootAt } from '../skills/reactrell/lib/files.mjs';

export const repo = fileURLToPath(new URL('../', import.meta.url));
export const exec = promisify(execFile);

export async function project(t) {
  const scratch = resolve(repo, '.tmp');
  await mkdir(scratch, { recursive: true });
  const root = await rootAt(await mkdtemp(resolve(scratch, 'test-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

export async function cli(root, entry, ...args) {
  return cliInput(root, entry, '', ...args);
}

export async function cliInput(root, entry, input, ...args) {
  const call = exec(process.execPath, [entry, ...args], { cwd: root, timeout: 15000 });
  call.child.stdin.on('error', () => {}); // The CLI may reject its arguments before reading input.
  call.child.stdin.end(input);
  const { stdout } = await call;
  return JSON.parse(stdout);
}
