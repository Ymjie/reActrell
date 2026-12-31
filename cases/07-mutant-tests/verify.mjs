import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const GOOD_PATH = resolve('src/slug.mjs');
const MUTANTS = {
  'no-lowercase': s => s.replace('.toLowerCase()', ''),
  'no-fold': s => s.replace(".normalize('NFD').replace(/\\p{Diacritic}/gu, '')", 'String(text)').replace('String(text)', 'String(text)', 1),
  'no-collapse': s => s.replace('/g, \'-\')', '/g, \'-\')').replace('[^a-z0-9]+', '[^a-z0-9]'),
  'no-trim': s => s.replace(".replace(/^-+|-+$/g, '')", ''),
  'keeps-underscore': s => s.replace('[^a-z0-9]+', '[^a-z0-9_]+'),
  'drops-digits': s => s.replace('[^a-z0-9]+', '[^a-z]+'),
  'empty-is-dash': s => s.replace(".replace(/^-+|-+$/g, '')", ".replace(/^-+|-+$/g, '') || '-'"),
};
const testRel = process.argv[2] ?? 'test/slug.test.mjs';
const candidate = resolve(testRel);
const failures = [];
if (!existsSync(candidate)) {
  console.log(JSON.stringify({ pass: false, failures: [`missing test file: ${testRel}`] }));
  process.exit(1);
}
const good = (await import('node:fs')).readFileSync(GOOD_PATH, 'utf8');
function runWith(source) {
  const dir = mkdtempSync(join(tmpdir(), 'slug-'));
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'test'), { recursive: true });
  writeFileSync(join(dir, 'src', 'slug.mjs'), source);
  copyFileSync(candidate, join(dir, 'test', 'slug.test.mjs'));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', 'test/slug.test.mjs'], { cwd: dir, encoding: 'utf8', timeout: 30000, env });
  rmSync(dir, { recursive: true, force: true });
  return run.status;
}
if (runWith(good) !== 0) failures.push('tests fail against the correct implementation');
else {
  for (const [name, mutate] of Object.entries(MUTANTS)) {
    const source = mutate(good);
    if (source === good) { failures.push(`verifier bug: mutant ${name} did not change source`); continue; }
    if (runWith(source) === 0) failures.push(`test suite does not catch mutant: ${name}`);
  }
}
const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
