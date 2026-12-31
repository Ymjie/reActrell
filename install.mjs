#!/usr/bin/env node
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, directory, manifest, putDirectory, requireThat, rootAt } from './skills/reactrell/lib/files.mjs';

async function install() {
  const { values, positionals } = parseArgs({ allowPositionals: true,
    options: { pi: { type: 'boolean' }, help: { type: 'boolean' } } });
  const usage = 'node install.mjs PROJECT [--pi]  (existing project directory; no global install)';
  if (values.help) return usage;
  requireThat(positionals.length === 1, usage);
  const root = await rootAt(positionals[0]);
  const source = fileURLToPath(new URL('./skills/reactrell/', import.meta.url));
  const skill = '.agents/skills/reactrell';
  const files = await bundle(source);
  for (const name of ['SKILL.md', 'run.mjs', 'hosts/pi.ts', 'lab.mjs']) {
    requireThat(files.has(name), `Incomplete source: missing ${name}`);
  }
  const targets = [[skill, files]];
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
  for (const [target, contents] of fresh) await putDirectory(root, target, contents);
  return { project: root, installed: fresh.map(([target]) => target), skill,
    pi: !!values.pi, next: 'Start a new session or reload the project resources.' };
}

try {
  const result = await install();
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
